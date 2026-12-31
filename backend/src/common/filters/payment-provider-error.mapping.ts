import { ServiceUnavailableException } from '@nestjs/common';

/**
 * An error of the payment provider (Stripe) that no route handled carries an HTTP status and a
 * text written for the operator (names of prices, customers, addresses), which Nest would answer as
 * they are. The answer is a 503 `PAYMENT_PROVIDER_ERROR` instead, and the log says what failed. Never
 * a 502: a proxy in front of the server puts its own page in its place, and the message is lost.
 */
export const PAYMENT_PROVIDER_ERROR_CODE = 'PAYMENT_PROVIDER_ERROR';

type ProviderError = { type?: unknown; code?: unknown; param?: unknown; statusCode?: unknown; requestId?: unknown };

/** What failed, for a log line: codes and the provider's request id, never its text, which may quote a person. */
export function paymentProviderErrorDetail(error: unknown): string {
  const { type, code, param, statusCode, requestId } = (error ?? {}) as ProviderError;
  return `${type ?? (error as Error | null)?.name ?? 'Error'} code=${code ?? '-'} param=${param ?? '-'} status=${statusCode ?? '-'} request=${requestId ?? '-'}`;
}

/** A 503 for an error of the payment provider that carries an HTTP status, or null for any other error. */
export function mapPaymentProviderError(exception: unknown): ServiceUnavailableException | null {
  const error = exception as ProviderError | null;
  if (typeof error?.type !== 'string' || !error.type.startsWith('Stripe') || !error.statusCode) return null;
  return new ServiceUnavailableException({
    statusCode: 503,
    error: 'Service Unavailable',
    code: PAYMENT_PROVIDER_ERROR_CODE,
    message: 'The payment service could not complete this request.',
  });
}

export function paymentProviderErrorLogLine(req: { method?: string; originalUrl?: string; url?: string } | undefined, exception: unknown): string {
  const path = String(req?.originalUrl ?? req?.url ?? '').split('?')[0];
  return `[billing] ${req?.method ?? ''} ${path}: ${paymentProviderErrorDetail(exception)} answered 503 ${PAYMENT_PROVIDER_ERROR_CODE}`;
}
