/**
 * The reasons a provider's configuration is incomplete, by code. The adapters write these messages;
 * the AI settings carry their codes (`provider_validation_codes`), which the screens and the audit
 * history name in the person's language.
 */
export const PROVIDER_VALIDATION_MESSAGES = {
  provider_required: 'Provider is required.',
  unknown_provider: 'Unknown provider.',
  api_key_required: 'API key is required.',
  model_required: 'Model is required.',
  endpoint_required: 'Endpoint URL is required.',
} as const;

export type ProviderValidationCode = keyof typeof PROVIDER_VALIDATION_MESSAGES;

const CODE_BY_MESSAGE = new Map<string, ProviderValidationCode>(
  (Object.entries(PROVIDER_VALIDATION_MESSAGES) as Array<[ProviderValidationCode, string]>).map(([code, message]) => [message, code]),
);

/** The code of an adapter's message; null for a message of no listed reason. */
export function providerValidationCode(message: string): ProviderValidationCode | null {
  return CODE_BY_MESSAGE.get(message) ?? null;
}
