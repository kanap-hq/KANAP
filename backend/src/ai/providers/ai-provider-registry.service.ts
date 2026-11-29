import { Injectable } from '@nestjs/common';
import { CustomAiProviderAdapter } from './custom-ai-provider.adapter';
import { AnthropicAiProviderAdapter } from './anthropic-ai-provider.adapter';
import { OllamaAiProviderAdapter } from './ollama-ai-provider.adapter';
import { OpenAiProviderAdapter } from './openai-ai-provider.adapter';
import {
  AiProviderAdapter,
  AiProviderDescriptor,
  AiProviderId,
  AiProviderSettingsSnapshot,
} from './ai-provider.types';
import { PROVIDER_VALIDATION_MESSAGES } from './provider-validation';

@Injectable()
export class AiProviderRegistry {
  private readonly adapters = new Map<AiProviderId, AiProviderAdapter>();

  constructor(
    anthropic: AnthropicAiProviderAdapter,
    openai: OpenAiProviderAdapter,
    ollama: OllamaAiProviderAdapter,
    custom: CustomAiProviderAdapter,
  ) {
    for (const adapter of [anthropic, openai, ollama, custom]) {
      this.adapters.set(adapter.descriptor.id, adapter);
    }
  }

  list(): AiProviderDescriptor[] {
    return [...this.adapters.values()].map((adapter) => adapter.descriptor);
  }

  get(providerId: string | null | undefined): AiProviderAdapter | null {
    if (!providerId) return null;
    return this.adapters.get(providerId as AiProviderId) ?? null;
  }

  toSnapshot(settings: AiProviderSettingsSnapshot): AiProviderSettingsSnapshot {
    return {
      llm_provider: settings.llm_provider,
      llm_model: settings.llm_model,
      llm_endpoint_url: settings.llm_endpoint_url,
      has_llm_api_key: settings.has_llm_api_key,
    };
  }

  validate(settings: AiProviderSettingsSnapshot): string[] {
    const adapter = this.get(settings.llm_provider);
    if (!adapter) {
      return settings.llm_provider ? [PROVIDER_VALIDATION_MESSAGES.unknown_provider] : [PROVIDER_VALIDATION_MESSAGES.provider_required];
    }
    return adapter.validateConfiguration(this.toSnapshot(settings));
  }

  isChatReady(settings: AiProviderSettingsSnapshot): boolean {
    return this.validate(settings).length === 0;
  }
}
