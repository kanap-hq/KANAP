import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PlatformAdminGuard } from '../../auth/platform-admin.guard';
import { Tenant, TenantRequest } from '../../common/decorators';
import { MultiTenantOnlyGuard } from '../../common/feature-gates';
import {
  PROVIDER_TEST_MAX_RETRIES,
  PROVIDER_TEST_MAX_TOKENS,
  PROVIDER_TEST_TIMEOUT_MS,
  providerTestTotalTime,
} from '../provider-test.constants';
import { AiProviderRegistry } from '../providers/ai-provider-registry.service';
import { AiProviderTestResult, AiStreamEvent } from '../providers/ai-provider.types';
import { TestPlatformAiConfigDto } from './dto/test-platform-ai-config.dto';
import { UpdatePlatformAiConfigDto } from './dto/update-platform-ai-config.dto';
import { UpdateFreeMessageLimitDto } from './dto/update-free-message-limit.dto';
import { AiBuiltinUsageService } from './ai-builtin-usage.service';
import { BUILTIN_REASONING_EFFORT, PlatformAiConfigService } from './platform-ai-config.service';
import { PLATFORM_AI_LIMIT_BOUNDS } from './platform-ai-limits';
import { createRequestCommitThenRun } from '../../common/import-connection';
import { RATE_LIMITS } from '../../common/rate-limit';
import { OutsideCallLimit } from '../../common/rate-limit.guard';

@UseGuards(MultiTenantOnlyGuard, JwtAuthGuard, PlatformAdminGuard)
@Controller('admin/ai')
export class PlatformAiAdminController {
  constructor(
    private readonly platformAiConfig: PlatformAiConfigService,
    private readonly usageService: AiBuiltinUsageService,
    private readonly providerRegistry: AiProviderRegistry,
  ) {}

  @Get('config')
  async getConfig() {
    const [config, freeMessageLimit, usage] = await Promise.all([
      this.platformAiConfig.getConfig().catch(() => null),
      this.platformAiConfig.getFreeMessageLimit(),
      this.usageService.getUsageForAllTenants(),
    ]);

    return {
      config,
      available_providers: this.providerRegistry.list(),
      free_monthly_message_limit: freeMessageLimit,
      // The bounds the limits are refused out of: the page refuses the same before sending.
      limit_bounds: PLATFORM_AI_LIMIT_BOUNDS,
      usage,
    };
  }

  @Patch('config')
  async updateConfig(@Body() body: UpdatePlatformAiConfigDto, @Tenant() ctx: TenantRequest) {
    const config = await this.platformAiConfig.updateConfig(body, ctx.userId || null, { manager: ctx.manager });
    return { config };
  }

  @OutsideCallLimit(RATE_LIMITS.outsideServerTest)
  @Post('config/test')
  async testConfig(@Body() body: TestPlatformAiConfigDto, @Req() req: unknown): Promise<AiProviderTestResult> {
    const existing = await this.platformAiConfig.getRuntimeConfig().catch(() => null);
    let result!: AiProviderTestResult;
    // The request reads and writes nothing more: its connection is not held while the model answers.
    await createRequestCommitThenRun(req)(async () => { result = await this.testValues(body, existing); });
    return result;
  }

  private async testValues(
    body: TestPlatformAiConfigDto,
    existing: Awaited<ReturnType<PlatformAiConfigService['getRuntimeConfig']>> | null,
  ): Promise<AiProviderTestResult> {
    const provider = body.provider ?? existing?.provider ?? null;
    const model = body.model ?? existing?.model ?? null;
    const endpointUrl = body.endpoint_url ?? existing?.endpoint_url ?? null;
    const apiKey = body.api_key ?? existing?.apiKey ?? null;

    const validationErrors = this.providerRegistry.validate({
      llm_provider: provider,
      llm_model: model,
      llm_endpoint_url: endpointUrl,
      has_llm_api_key: !!apiKey,
    });
    if (validationErrors.length > 0) {
      return {
        ok: false,
        provider,
        model,
        latency_ms: null,
        message: 'Provider settings are incomplete.',
        validation_errors: validationErrors,
      };
    }

    const adapter = this.providerRegistry.get(provider);
    if (!adapter) {
      throw new BadRequestException('Unsupported AI provider.');
    }

    const startedAt = Date.now();
    const abort = new AbortController();
    const total = providerTestTotalTime();
    try {
      const stream = adapter.createStream({
        model: model!,
        apiKey,
        endpointUrl,
        endpointSource: 'platform',
        systemPrompt: 'Respond with a single word: ok.',
        messages: [{ role: 'user', content: 'Reply with ok.' }],
        tools: [],
        maxTokens: PROVIDER_TEST_MAX_TOKENS,
        timeoutMs: PROVIDER_TEST_TIMEOUT_MS,
        maxRetries: PROVIDER_TEST_MAX_RETRIES,
        // Test with the same capped effort production built-in calls use.
        reasoningEffort: BUILTIN_REASONING_EFFORT,
        signal: abort.signal,
      });

      const iterator = stream[Symbol.asyncIterator]();
      try {
        const first = await Promise.race([iterator.next(), total.passed]);
        if (!first.done && (first.value as AiStreamEvent | undefined)?.type === 'error') {
          return {
            ok: false,
            provider,
            model,
            latency_ms: Date.now() - startedAt,
            message: (first.value as { message?: string }).message || 'Provider test failed.',
            validation_errors: [],
          };
        }

        return {
          ok: true,
          provider,
          model,
          latency_ms: Date.now() - startedAt,
          message: 'Provider test succeeded.',
          validation_errors: [],
        };
      } finally {
        // Only the first event is read: closing the stream releases its connection. A provider that
        // does not hear the abort ends on its own: the answer to the screen does not wait for it.
        total.clear();
        abort.abort();
        void iterator.return?.(undefined).catch(() => undefined);
      }
    } catch (error) {
      return {
        ok: false,
        provider,
        model,
        latency_ms: Date.now() - startedAt,
        message: error instanceof Error && error.message.trim() ? error.message : 'Provider test failed.',
        validation_errors: [],
      };
    }
  }

  @Put('free-message-limit')
  async updateFreeMessageLimit(@Body() body: UpdateFreeMessageLimitDto, @Tenant() ctx: TenantRequest) {
    const limit = await this.platformAiConfig.updateFreeMessageLimit(body.monthly_message_limit, ctx.userId || null, { manager: ctx.manager });
    return { free_monthly_message_limit: limit };
  }

  @Get('usage')
  async getUsage() {
    return {
      items: await this.usageService.getUsageForAllTenants(),
    };
  }
}
