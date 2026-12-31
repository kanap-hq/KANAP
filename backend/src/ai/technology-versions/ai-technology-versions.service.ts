import { BadGatewayException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Features } from '../../config/features';
import { readTechnology } from '../../technologies/technology-rows';
import { TechnologiesService } from '../../technologies/technologies.service';
import { labelsNotRecorded } from '../../vulnerabilities/cited-versions';
import type { AiExecutionContext } from '../ai.types';
import { AiPolicyService } from '../ai-policy.service';
import { AiSettingsService } from '../ai-settings.service';
import { AiAgentLlmClient, agentCallCostEur, type AgentLlmRuntime, type AgentStructuredJsonModelResult } from '../control-plane/agent-control/ai-agent-llm-client';
import { DEFAULT_DAILY_COST_CAP_EUR, DEFAULT_DAILY_TOKEN_CAP } from '../control-plane/agent/agent-definition-defaults';
import { AiTenantExecutionService } from '../execution/ai-tenant-execution.service';
import { AiBuiltinUsageService } from '../platform/ai-builtin-usage.service';
import { BraveSearchService, type BraveSearchResult } from '../web-search/brave-search.service';
import { payloadOf, productOf, readVersions, searchQueries, VERSIONS_PROMPT, versionsSchema, type KadVersion, type Product, type RawVersions } from './ai-technology-versions.prompt';

/** `ai_runs.invocation_channel` of the versions Kad looks for. */
export const KAD_VERSIONS_CHANNEL = 'technology_versions';

const MAX_OUTPUT_TOKENS = 4_000;
/** One attempt of the model, asked twice at most: the answer comes before the proxy gives up (300 s). */
const ATTEMPT_TIMEOUT_MS = 90_000;
const ATTEMPT_TIMEOUT_MAX_MS = 120_000;
const RESULTS_PER_SEARCH = 8;

export type KadVersionsState = { available: boolean; web_search: boolean };
/** `web_search`: the versions come from pages read on the web, else from what the model knows. */
export type KadVersionsAnswer = { versions: KadVersion[]; web_search: boolean };

/**
 * Kad looks for the versions of a technology (lot V8 of 26.12.5): one call to the assistant's model, on
 * request, with a web search before it when the workspace has it. Nothing is written on the technology:
 * the person ticks and adds (`POST /technologies/:id/versions/bulk`).
 *
 * - The rights and refusals are the assistant's own for a write on a technology.
 * - Only the name and the publisher of the technology leave Kadratis.
 * - No transaction is open while the web or the model answers.
 * - Spending: the daily limits an agent has by default, per workspace; one included message per call on
 *   the included model.
 */
@Injectable()
export class AiTechnologyVersionsService {
  private readonly logger = new Logger(AiTechnologyVersionsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly policy: AiPolicyService,
    private readonly settings: AiSettingsService,
    private readonly tenantExecutor: AiTenantExecutionService,
    private readonly llm: AiAgentLlmClient,
    private readonly builtinUsage: AiBuiltinUsageService,
    private readonly braveSearch: BraveSearchService,
    private readonly technologies: TechnologiesService,
  ) {}

  /** Whether Kad can be asked by this person, and whether he would search the web. */
  async state(context: AiExecutionContext): Promise<KadVersionsState> {
    return this.tenantExecutor.runWithContext(context, async ({ manager }) => {
      try {
        await this.assertAvailable(context, manager);
      } catch (error) {
        if (error instanceof HttpException) return { available: false, web_search: false };
        throw error;
      }
      return { available: true, web_search: await this.searchesTheWeb(context.tenantId, manager) };
    });
  }

  async suggest(context: AiExecutionContext, idOrRef: string): Promise<KadVersionsAnswer> {
    const { tenantId } = context;
    const { product, runtime, web, technologyId } = await this.tenantExecutor.runWithContext(context, async (managed) => {
      const { manager } = managed;
      await this.assertAvailable(context, manager);
      const technology = await readTechnology(manager, tenantId, idOrRef);
      await this.assertWithinBudget(manager, tenantId);
      return {
        product: productOf(technology),
        runtime: await this.llm.resolveRuntime(managed),
        web: await this.searchesTheWeb(tenantId, manager),
        technologyId: technology.id,
      };
    });
    if (!runtime) throw noAnswer();
    if (runtime.source === 'builtin') await this.reserveMessage(tenantId);
    const results = web ? await this.search(product) : [];
    const raw = await this.ask(context, technologyId, product, results, runtime);
    if (!raw) throw noAnswer();
    const versions = readVersions(raw, results);
    // What the technology has, and what the window already offers, is not offered twice.
    const known = await this.tenantExecutor.runWithContext(context, async ({ manager }) => {
      const opts = { manager, tenantId };
      return [...(await this.technologies.listVersions(technologyId, opts)).items, ...(await this.technologies.citedVersions(technologyId, opts)).versions];
    });
    const kept = new Set(labelsNotRecorded(versions.map(({ label }) => label), known));
    return { versions: versions.filter(({ label }) => kept.has(label)), web_search: results.length > 0 };
  }

  private async assertAvailable(context: AiExecutionContext, manager: EntityManager): Promise<void> {
    await this.policy.assertWriteAccess(context, 'infrastructure', manager);
  }

  private async searchesTheWeb(tenantId: string, manager: EntityManager): Promise<boolean> {
    return Features.AI_WEB_SEARCH_READY && (await this.settings.get(tenantId, { manager })).web_search_enabled === true;
  }

  private async assertWithinBudget(manager: EntityManager, tenantId: string): Promise<void> {
    const [today]: Array<{ tokens: string; cost: string }> = await manager.query(
      `SELECT COALESCE(sum((usage_json->>'total_tokens')::numeric), 0) AS tokens, COALESCE(sum((cost_json->>'estimated_cost_eur')::numeric), 0) AS cost
         FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = $2 AND created_at >= date_trunc('day', now())`,
      [tenantId, KAD_VERSIONS_CHANNEL],
    );
    if (Number(today.tokens) >= DEFAULT_DAILY_TOKEN_CAP || Number(today.cost) >= DEFAULT_DAILY_COST_CAP_EUR) {
      throw new HttpException({ code: 'AI_DAILY_LIMIT_REACHED', message: 'The daily limit of this work of the assistant is reached for this workspace.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async reserveMessage(tenantId: string): Promise<void> {
    try {
      await this.builtinUsage.reserveMessageDetached(tenantId, await this.builtinUsage.getMonthlyLimit());
    } catch (error) {
      if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.TOO_MANY_REQUESTS) throw error;
      throw new HttpException({ code: 'AI_INCLUDED_QUOTA_USED', message: 'The included messages of this month are used up.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /** The pages found, each once. None when the search fails: the model answers from what it knows, and the screen says so. */
  private async search(product: Product): Promise<BraveSearchResult[]> {
    const found = await Promise.all(searchQueries(product).map((query) => this.braveSearch.search(query, { count: RESULTS_PER_SEARCH }).catch((error) => {
      this.logger.warn(`The web search for the versions of a technology failed: ${messageOf(error)}`);
      return [] as BraveSearchResult[];
    })));
    return Array.from(new Map(found.flat().filter(({ url }) => url).map((result) => [result.url, result])).values());
  }

  /** One call, and what it cost, written whatever becomes of its answer. Null: no usable answer. */
  private async ask(context: AiExecutionContext, technologyId: string, product: Product, results: BraveSearchResult[], runtime: AgentLlmRuntime): Promise<RawVersions | null> {
    const userPayload = payloadOf(product, new Date().toISOString().slice(0, 10), results);
    const startedAt = new Date();
    let result: AgentStructuredJsonModelResult<RawVersions> | null = null;
    try {
      // The runtime is given: the client reads nothing in the database.
      result = await this.llm.callStructuredJsonModel<RawVersions>({ ...context, manager: this.dataSource.manager }, {
        taskName: 'technology_versions', systemPrompt: VERSIONS_PROMPT, userPayload, schema: versionsSchema,
        runtime: { ...runtime, modelTimeoutMs: Math.min(runtime.modelTimeoutMs ?? ATTEMPT_TIMEOUT_MS, ATTEMPT_TIMEOUT_MAX_MS) },
        maxTokens: MAX_OUTPUT_TOKENS, timeoutEnvName: 'AI_CHAT_PROVIDER_TIMEOUT_MS', defaultTimeoutMs: ATTEMPT_TIMEOUT_MS,
      });
      if (result && !result.ok) this.logger.warn(`Kad's model gave no usable answer on the versions of a technology of ${context.tenantId}: ${result.metadata.failure?.kind}`);
    } catch (error) {
      this.logger.warn(`Kad's model failed on the versions of a technology of ${context.tenantId}: ${messageOf(error)}`);
    }
    // A provider that reports no usage: about four characters a token.
    const estimate = (text: string) => Math.ceil(text.length / 4);
    const input = result ? result.usage?.input_tokens ?? estimate(VERSIONS_PROMPT + JSON.stringify(userPayload)) : 0;
    const output = result ? result.usage?.output_tokens ?? estimate(result.text ?? '') : 0;
    const cost = result ? agentCallCostEur(input, output, runtime, result.usage) : 0;
    await this.tenantExecutor.runWithContext(context, ({ manager }) => manager.query(
      `INSERT INTO ai_runs (tenant_id, user_id, request_id, invocation_channel, trigger_kind, status, input_summary, usage_json, cost_json, started_at, completed_at)
       VALUES ($1, $2, $3, $4, 'human_user', $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, now())`,
      [context.tenantId, context.userId, context.requestId ?? null, KAD_VERSIONS_CHANNEL, result?.ok ? 'completed' : 'failed',
        JSON.stringify({ technology_id: technologyId, web_results: results.length }),
        JSON.stringify({ input_tokens: input, output_tokens: output, total_tokens: input + output }),
        JSON.stringify({ estimated_cost_eur: cost, technology_versions: { estimated_cost_eur: cost, model: `${runtime.providerId}:${runtime.model}` } }),
        startedAt],
    ));
    return result?.ok ? result.value : null;
  }
}

const noAnswer = () => new BadGatewayException({ code: 'AI_NO_ANSWER', message: 'The assistant gave no usable answer.' });
const messageOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 300);
