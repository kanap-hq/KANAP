/**
 * Shared cross rate guard.
 *
 * `isUsableRate` was redefined in three modules (the manual rates, the ingestion and the exchange
 * rates block the assistant reads), in the same words. It lives here so there is one definition to
 * reason about: a rate is read when it is finite and strictly positive.
 */
export function isUsableRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}