import type { EntityManager } from 'typeorm';
import type { PermissionLevel } from '../../permissions/permissions.service';
import { z } from 'zod';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiWriteLanguage } from '../ai-write-texts';
import {
  AiBulkEditPreviewDto,
  AiExecutionContextWithManager,
  AiImportMappingPreviewDto,
  AiLinesByOutcomeDto,
  AiMutationPreviewChangeDto,
  AiMutationPreviewDto,
  AiMutationWriteToolName,
  AiWritePreviewCapabilityDto,
} from '../ai.types';

/**
 * An approval the operation refuses, with values the card keeps once its execution is undone (lot I2
 * of 26.11.9: what the load of an import refused, row by row, which the failed card shows).
 */
export class AiPreviewExecutionRefusal extends Error {
  constructor(message: string, readonly kept: Record<string, unknown>) {
    super(message);
  }
}

/**
 * An approval that met a concurrent change of what it locks (a 409 `retry` of the interface commands):
 * like a lock wait of the database, nothing was written and the card stays to approve again.
 */
export class AiPreviewExecutionRetry extends Error {}

const AFTER_ROLLBACK = Symbol('aiExecutionAfterRollback');

type AfterRollback = (manager: EntityManager) => Promise<void>;

/**
 * What an approval still writes once its execution is rolled back to the savepoint, in the
 * approval's transaction (`AiMutationPreviewService`): attached to the error the operation throws.
 * A relation's record the other end marked while the approval held it is dated so (lot K2f,
 * `common/relations/linked-ends.ts`).
 */
export function afterExecutionRollback(error: unknown, run: AfterRollback): void {
  if (error && typeof error === 'object') (error as { [AFTER_ROLLBACK]?: AfterRollback })[AFTER_ROLLBACK] = run;
}

/** Runs what `error` carries (`afterExecutionRollback`), right after the rollback to the savepoint. */
export async function runAfterExecutionRollback(error: unknown, manager: EntityManager): Promise<void> {
  const run = error && typeof error === 'object' ? (error as { [AFTER_ROLLBACK]?: AfterRollback })[AFTER_ROLLBACK] : undefined;
  if (run) await run(manager);
}

export type AiPreparedMutationPreview = {
  targetEntityType: string;
  targetEntityId: string | null;
  mutationInput: Record<string, unknown>;
  currentValues: Record<string, unknown> | null;
};

export type AiMutationPreviewPresentation = {
  target: AiMutationPreviewDto['target'];
  changes: Record<string, AiMutationPreviewChangeDto>;
  summary: string;
  /** The column mapping of an import (`prepare_import_mapping`). */
  importMapping?: AiImportMappingPreviewDto;
  /** The records a change in bulk lists (`bulk_update_*`). */
  bulkEdit?: AiBulkEditPreviewDto;
  /** What the model is told to do next about this card. */
  assistantNote?: string;
  /** The lines of the count by outcome, for the model's answer (`AiLinesByOutcomeDto`). */
  linesByOutcome?: AiLinesByOutcomeDto;
  /** The card's error in the person's language, when the operation words its own (else the fixed preview errors). */
  errorMessage?: string;
};

/** Read scope needed by the displayed data of a saved interface or related deletion card. */
export type InterfaceCardReads = {
  applications?: boolean;
  infrastructure?: boolean;
  directConnection?: boolean;
  companies?: boolean;
  knowledge?: boolean;
};

export interface AiMutationOperation<TInput = unknown> {
  interfaceCardReads?(preview: AiMutationPreview): InterfaceCardReads | null;
  readonly toolName: AiMutationWriteToolName;
  readonly description: string;
  readonly inputSchema: z.ZodTypeAny;
  readonly inputSummary: Record<string, string>;
  readonly businessResource: string;
  readonly businessResources?: readonly string[];
  readonly writePreview: AiWritePreviewCapabilityDto;
  /**
   * The level the record is opened at for a Business Contributor's participation, when the screen
   * route opens it at another level than the write's (`assertRecordInWriteScope`): the Costs tab's
   * writes open the project or the request at reader level, then ask the costs right.
   */
  readonly recordScopeLevel?: PermissionLevel;

  resolveBusinessResource?(params: {
    input?: TInput;
    preview?: AiMutationPreview;
  }): string;

  /** The family the write's level and field rules apply to, when the input names no `entity_type`. */
  resolveWriteFamily?(params: {
    input?: TInput;
    preview?: AiMutationPreview;
  }): string;

  prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: TInput,
  ): Promise<AiPreparedMutationPreview>;

  /** Whether `replacement` replaces the person's `pending` preview of this tool in the conversation: the pending one then expires. */
  replacesPendingPreview?(pending: AiMutationPreview, replacement: AiMutationPreview): boolean;

  /**
   * With `replacesPendingPreview`: what the previews that replace one another share, read from an
   * input or a stored `mutation_input` (an import's attached file). The creations and the choices of
   * one scope in a conversation take turns (an advisory lock), so that one preview stays pending.
   */
  replacementScope?(input: Record<string, unknown>): string | null;

  /**
   * Whether a pending preview can be approved as it stands (an import whose check refused the file
   * cannot). "Approve all" leaves out the ones that cannot; approved on its own, one fails.
   */
  isApprovable?(preview: AiMutationPreview): boolean;

  /**
   * Why a pending preview's approval is refused while the preview stays pending (an import with
   * nothing to import, which a choice on the card can change), or null. A fixed preview error
   * (`ai-write-texts`), checked before anything runs.
   */
  approvalRefusal?(preview: AiMutationPreview): string | null;

  /**
   * A change in bulk recounted with records the person left out (lot K2e of 26.12.1): the new card,
   * from the stored selection and the change already resolved, never from the model's words again.
   * `excluded` are ids the card lists; any other is refused. The left out records stay listed, unticked.
   */
  prepareExclusions?(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
    excluded: string[],
  ): Promise<AiPreparedMutationPreview>;

  /** The card of a preview: its summary in the person's language (English when not given). */
  presentPreview(preview: AiMutationPreview, language?: AiWriteLanguage): AiMutationPreviewPresentation;

  executePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<void>;

  prepareReversePreview?(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview>;

  /**
   * The inputs of every plan step of this tool, when there are two or more: throws when two of
   * them reach the same records, before the plan is saved.
   */
  assertPlanStepsDisjoint?(
    context: AiExecutionContextWithManager,
    inputs: Array<Record<string, unknown>>,
  ): Promise<void>;
}
