import { Injectable } from '@nestjs/common';
import {
  AiProviderAdapter,
  AiProviderDescriptor,
  AiProviderSettingsSnapshot,
  AiStreamEvent,
  AiStreamParams,
} from './ai-provider.types';
import { openaiCompatibleStream } from './openai-stream.util';
import { PROVIDER_VALIDATION_MESSAGES } from './provider-validation';

@Injectable()
export class OllamaAiProviderAdapter implements AiProviderAdapter {
  readonly descriptor: AiProviderDescriptor = {
    id: 'ollama',
    label: 'Ollama',
    description: 'Self-hosted Ollama with OpenAI-compatible streaming and tool calling.',
    capabilities: {
      supportsStreaming: true,
      supportsToolCalling: true,
      requiresApiKey: false,
      allowsCustomEndpoint: true,
      contextWindow: null,
    },
  };

  validateConfiguration(settings: AiProviderSettingsSnapshot): string[] {
    const errors: string[] = [];
    if (!settings.llm_model) errors.push(PROVIDER_VALIDATION_MESSAGES.model_required);
    if (!settings.llm_endpoint_url) errors.push(PROVIDER_VALIDATION_MESSAGES.endpoint_required);
    return errors;
  }

  async *createStream(params: AiStreamParams): AsyncGenerator<AiStreamEvent> {
    yield* openaiCompatibleStream({
      ...params,
      providerId: this.descriptor.id,
      endpointUrl: params.endpointUrl,
      apiKey: params.apiKey || 'ollama',
    });
  }
}
