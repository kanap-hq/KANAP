import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { readDeploymentDesignations } from '../../app-instances/deployment-designation';
import { codedErrorOf } from '../../applications/application-rules';
import { Features } from '../../config/features';
import type { InterfaceInstanceChangePreview } from '../../interface-bindings/interface-instance-commands.service';
import type { PathBindingEnvironments } from '../../interface-bindings/interface-path-rule';
import type { InterfaceChangesService } from '../../interface-changes/interface-changes.service';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import type { AiMutationPreview } from '../ai-mutation-preview.entity';
import type { AiPolicyService } from '../ai-policy.service';
import {
  DEPLOYMENT_ENVIRONMENT_SCREEN_MESSAGE, INTERFACE_BINDING_SCREEN_MESSAGE, INTERFACE_CHANGE_OFF_MESSAGE, INTERFACE_CHANGE_REFUSED_MESSAGE,
  INTERFACE_CHANGE_STALE_MESSAGE, INTERFACE_ROUTE_SCREEN_MESSAGE, type InterfaceRefusalKind,
} from '../ai-write-texts';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiBusinessRecordMutationSupportService } from './ai-business-record-mutation-support.service';
import { buildAiMutationAudit } from './ai-mutation-audit.util';
import { AiPreviewExecutionRefusal } from './ai-mutation-operation.types';

/**
 * The base of Kad's writes on the interface model (instances and bindings now; sharing, route and
 * series next): the commands and previews of the Environments tab (`InterfaceChangesService`), run
 * with the person's rights as a request carries them. The commands do not read
 * `INTERFACE_TARGET_MODEL`: each write checks it here, at its card and at its approval. The card
 * keeps the server's preview and its fingerprint; the approval sends that fingerprint, and a refusal
 * of the commands becomes a sentence of `ai-write-texts`, never their English or their code.
 */

/** A write of the interface model while the switch is off: refused, at the card and at the approval. */
export function assertInterfaceTargetModel(): void {
  if (!Features.INTERFACE_TARGET_MODEL) throw new BadRequestException(INTERFACE_CHANGE_OFF_MESSAGE);
}

/** The person as the commands read their author (`assertInterfaceWriter`): the rights of the policy, the session's tenant. */
export async function interfaceChangeReader(policy: AiPolicyService, context: AiExecutionContextWithManager): Promise<InterfaceUsageReader> {
  const access = await policy.effectiveAccess(context, context.manager);
  return { tenantId: context.tenantId, userId: context.userId, isAdmin: access.isAdmin, permissions: access.permissions };
}

/** What a card keeps of the server's preview to say, at its approval, what differs: each binding's environments. */
export type StoredInterfaceUsage = { key: string; source_environment: string | null; target_environment: string | null };

/**
 * The server's preview of `command`, for a card. A preview that blocks refuses the card with its
 * reasons, each one after the leg it is about (`stepName` of a binding key such as `new:0`).
 */
export async function previewInterfaceChange(
  changes: InterfaceChangesService, reader: InterfaceUsageReader, context: AiExecutionContextWithManager,
  command: Record<string, unknown>, stepName: (key: string) => string | null,
): Promise<InterfaceInstanceChangePreview> {
  const preview = await changes.preview({ command }, reader, { manager: context.manager }) as InterfaceInstanceChangePreview;
  if (preview.blockers.length) {
    const reasons = preview.blockers.map((blocker) => {
      const step = typeof blocker.params?.binding === 'string' ? stepName(blocker.params.binding) : null;
      return step ? `${step}: ${blocker.message}` : blocker.message;
    });
    throw new BadRequestException(`This change cannot be made. ${reasons.join(' ')}`);
  }
  return preview;
}

export function storedInterfaceUsages(preview: InterfaceInstanceChangePreview): StoredInterfaceUsage[] {
  return preview.usages.map((row) => ({ key: row.id, source_environment: row.source_environment, target_environment: row.target_environment }));
}

/** The coded refusals of the commands, by the reason the card gives; any other code gives no reason. */
const REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  INTERFACE_NOT_FOUND: 'gone', INTERFACE_INSTANCE_NOT_FOUND: 'gone', INTERFACE_BINDING_NOT_FOUND: 'gone',
  INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND: 'deployment', MODULE_RIGHT_REQUIRED: 'right',
  INTERFACE_PATH_FOREIGN_LEG: 'route', INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'route', INTERFACE_PATH_CONTRADICTS_STEP: 'route',
  INTERFACE_PATH_WRONG_APPLICATION: 'application', INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'application',
  INTERFACE_PATH_DUPLICATE_CELL: 'taken', INTERFACE_BINDING_TAKEN: 'taken',
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'companies', INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companies',
};

/**
 * Applies the card's command with its fingerprint, the assistant as the source of the history and the
 * card as its operation reference. A 409 (state changed, confirmation, retry) and a coded refusal
 * become an `AiPreviewExecutionRefusal` whose message is fixed and whose `interface_change_refusal`
 * the card words; nothing was written (the approval rolls back to its savepoint).
 */
export async function applyInterfaceChange(
  changes: InterfaceChangesService, reader: InterfaceUsageReader, context: AiExecutionContextWithManager, preview: AiMutationPreview,
): Promise<void> {
  const { command, fingerprint } = (preview.mutation_input ?? {}) as { command?: Record<string, unknown>; fingerprint?: string };
  if (!command || typeof fingerprint !== 'string') throw new BadRequestException('Preview is missing its change.');
  try {
    await changes.apply({ command, fingerprint }, reader, { manager: context.manager, audit: buildAiMutationAudit(preview) });
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const { code } = codedErrorOf(error);
    if (error.getStatus() === 409) {
      const after = (error.getResponse() as { preview?: InterfaceInstanceChangePreview }).preview?.usages;
      const before = (preview.current_values?.usages ?? []) as StoredInterfaceUsage[];
      throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_STALE_MESSAGE, {
        interface_change_refusal: { kind: 'stale', ...(after ? { differences: usageDifferences(before, after) } : {}) },
      });
    }
    if (!code) throw error;
    throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: REFUSAL_KINDS[code] ?? 'other' } });
  }
}

/** The bindings whose environments differ from the card's: their key, before (null when new to the path) and after. */
function usageDifferences(before: StoredInterfaceUsage[], after: PathBindingEnvironments[]) {
  const held = new Map(before.map((row) => [row.key, row]));
  return after.flatMap((row) => {
    const was = held.get(row.id);
    if (was && was.source_environment === row.source_environment && was.target_environment === row.target_environment) return [];
    return [{ key: row.id, before: was ? [was.source_environment, was.target_environment] : null, after: [row.source_environment, row.target_environment] }];
  });
}

const SCREEN_ONLY: Record<string, string> = {
  INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED: INTERFACE_ROUTE_SCREEN_MESSAGE,
  INTERFACE_BINDING_PREVIEW_REQUIRED: INTERFACE_BINDING_SCREEN_MESSAGE,
  deployment_environment_preview_required: DEPLOYMENT_ENVIRONMENT_SCREEN_MESSAGE,
};

/**
 * The approval of another write (`update_business_record` of an interface, a deployment's environment)
 * that met a change only a preview makes: its fixed sentence, switch on only (off, the card fails as
 * it does today).
 */
export function interfacePreviewRequiredMessage(error: unknown): string | null {
  if (!Features.INTERFACE_TARGET_MODEL) return null;
  const { code } = codedErrorOf(error);
  return (code && SCREEN_ONLY[code]) || null;
}

type AttachmentInstance = { id: string; name: string | null };
const nameKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

/** The instances of an interface in one attachment, unnamed first. */
export function readAttachmentInstances(context: AiExecutionContextWithManager, interfaceId: string, environment: string): Promise<AttachmentInstance[]> {
  return context.manager.query(
    `SELECT id, name FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = $3
      ORDER BY lower(name) NULLS FIRST, id`, [context.tenantId, interfaceId, environment],
  );
}

/**
 * The instance the person designates in an attachment (`where`, such as "INT-31 in QA"): the only one,
 * or the one of `name`. Several left: an ambiguity said with their names, never a choice.
 */
export function pickAttachmentInstance(rows: AttachmentInstance[], name: string | undefined, where: string): AttachmentInstance {
  const matches = name === undefined ? rows : rows.filter((row) => nameKey(row.name) === nameKey(name));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new NotFoundException(`${where} has no instance${name === undefined ? '' : ` named "${name}"`}.`);
  const names = matches.map((row) => (row.name ? `"${row.name}"` : 'one without a name')).join(', ');
  throw new BadRequestException(`${where} has ${matches.length} instances (${names}): say which one by its name.`);
}

/** An end of a binding as the model names it: an application, its environment (the instance's when left out), and a name when it has several there. */
export type InterfaceDeploymentEnd = { application: string; environment?: string; deployment?: string };
export type ResolvedDeployment = {
  id: string; application: string; environment: string; name: string | null; companies: string[] | null; alone: boolean;
};

/**
 * The deployments of `ends`, in one read: each application by its reference or exact name (in the
 * person's reach), then its deployment in the environment, told apart by name when there are several.
 * None or several: refused with the deployments found, never a first match.
 */
export async function resolveInterfaceDeployments(
  context: AiExecutionContextWithManager, records: AiBusinessRecordMutationSupportService, ends: InterfaceDeploymentEnd[], environment: string,
): Promise<ResolvedDeployment[]> {
  const applications = new Map<string, { id: string; label: string }>();
  for (const ref of new Set(ends.map((end) => end.application))) applications.set(ref, await records.resolveRecordReference(context, 'applications', ref));
  const rows: Array<{ id: string; application_id: string; environment: string; name: string | null }> = await context.manager.query(
    'SELECT id, application_id, environment, name FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])',
    [context.tenantId, [...new Set([...applications.values()].map((row) => row.id))]],
  );
  const designations = await readDeploymentDesignations(context.manager, context.tenantId, rows.map((row) => row.id));
  return ends.map((end) => {
    const application = applications.get(end.application)!;
    const wanted = end.environment ?? environment;
    const found = rows.filter((row) => row.application_id === application.id && row.environment === wanted
      && (end.deployment === undefined || nameKey(row.name) === nameKey(end.deployment)));
    const where = `${application.label} in ${wanted}${end.deployment === undefined ? '' : ` named "${end.deployment}"`}`;
    if (!found.length) throw new NotFoundException(`No deployment of ${where}.`);
    const label = (id: string) => designations.get(id.toLowerCase())!;
    if (found.length > 1) {
      const names = found.map((row) => [label(row.id).name, ...(label(row.id).companies.map((company) => company.name))].filter(Boolean).join(' · ') || 'no name');
      throw new BadRequestException(`${found.length} deployments of ${where} (${names.join('; ')}): name one (deployment).`);
    }
    const designation = label(found[0].id);
    return {
      id: found[0].id, application: application.label, environment: wanted, name: designation.name || null,
      companies: designation.shared ? null : designation.companies.map((company) => company.name), alone: designation.alone,
    };
  });
}
