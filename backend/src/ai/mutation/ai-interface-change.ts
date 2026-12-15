import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { readDeploymentDesignations } from '../../app-instances/deployment-designation';
import { deploymentOfCompany } from '../../app-instances/deployment-label';
import { codedErrorOf } from '../../applications/application-rules';
import { moduleRightRequired } from '../../auth/module-right-required';
import { Features } from '../../config/features';
import type { InterfaceInstanceChangePreview } from '../../interface-bindings/interface-instance-commands.service';
import type { PathBindingEnvironments } from '../../interface-bindings/interface-path-rule';
import type { InterfaceChangesService } from '../../interface-changes/interface-changes.service';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { aiDeploymentLabel, type AiDeploymentCardPieces } from '../ai-deployment-read';
import type { AiMutationPreview } from '../ai-mutation-preview.entity';
import type { AiPolicyService } from '../ai-policy.service';
import {
  DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE, INTERFACE_CHANGE_OFF_MESSAGE, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_CHANGE_RIGHT_MESSAGE,
  INTERFACE_CHANGE_STALE_MESSAGE, INTERFACE_ROUTE_SCREEN_MESSAGE, type InterfaceRefusalKind,
} from '../ai-write-texts';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiBusinessRecordMutationSupportService } from './ai-business-record-mutation-support.service';
import { buildAiMutationAudit } from './ai-mutation-audit.util';
import { AiPreviewExecutionRefusal, AiPreviewExecutionRetry } from './ai-mutation-operation.types';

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
  INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND: 'deployment',
  INTERFACE_PATH_FOREIGN_LEG: 'route', INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'route', INTERFACE_PATH_CONTRADICTS_STEP: 'route',
  INTERFACE_PATH_WRONG_APPLICATION: 'application', INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'application',
  INTERFACE_PATH_DUPLICATE_CELL: 'taken', INTERFACE_BINDING_TAKEN: 'taken',
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'companies', INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companies',
};

/** The card no longer holds (`assertCardHolds` of an operation): nothing is written, the card says the data changed. */
export const staleInterfaceCard = () => new AiPreviewExecutionRefusal(INTERFACE_CHANGE_STALE_MESSAGE, { interface_change_refusal: { kind: 'stale' } });

/**
 * Applies the card's command with its fingerprint, the assistant as the source of the history and the
 * card as its operation reference. `assertCardHolds` runs first, in the same refusals: what the card
 * shows that the server's fingerprint does not cover. A 409 (state changed, confirmation) and a coded
 * refusal become an `AiPreviewExecutionRefusal` whose message is fixed and whose
 * `interface_change_refusal` the card words; a 409 `retry` (a concurrent change of the locked scope)
 * leaves the card pending. Nothing was written (the approval rolls back to its savepoint).
 */
export async function applyInterfaceChange(
  changes: InterfaceChangesService, reader: InterfaceUsageReader, context: AiExecutionContextWithManager, preview: AiMutationPreview,
  assertCardHolds: () => Promise<void>,
): Promise<void> {
  const { command, fingerprint } = (preview.mutation_input ?? {}) as { command?: Record<string, unknown>; fingerprint?: string };
  if (!command || typeof fingerprint !== 'string') throw new BadRequestException('Preview is missing its change.');
  try {
    await assertCardHolds();
    await changes.apply({ command, fingerprint }, reader, { manager: context.manager, audit: buildAiMutationAudit(preview) });
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const { code } = codedErrorOf(error);
    if (code === 'retry') throw new AiPreviewExecutionRetry(error.message);
    if (error.getStatus() === 409) {
      const after = (error.getResponse() as { preview?: InterfaceInstanceChangePreview }).preview?.usages;
      const before = (preview.current_values?.usages ?? []) as StoredInterfaceUsage[];
      throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_STALE_MESSAGE, {
        interface_change_refusal: { kind: 'stale', ...(after ? { differences: usageDifferences(before, after) } : {}) },
      });
    }
    if (code === 'MODULE_RIGHT_REQUIRED') throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_RIGHT_MESSAGE, { interface_change_refusal: { kind: 'right' } });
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

/**
 * The approval of `update_business_record` on an interface that met a route change only the screen's
 * preview makes (IF-I21): its fixed sentence, switch on only (off, the card fails as it does today).
 */
export function interfacePreviewRequiredMessage(error: unknown): string | null {
  return Features.INTERFACE_TARGET_MODEL && codedErrorOf(error).code === 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED' ? INTERFACE_ROUTE_SCREEN_MESSAGE : null;
}

/**
 * A deployment card whose rehearsal met the move of interface instances only a preview makes (IF-D06):
 * a plain refusal for the model, switch on only; `null` keeps the error as it is.
 */
export function deploymentEnvironmentRefusal(error: unknown): BadRequestException | null {
  return Features.INTERFACE_TARGET_MODEL && codedErrorOf(error).code === 'deployment_environment_preview_required'
    ? new BadRequestException(DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE) : null;
}

type AttachmentInstance = { id: string; name: string | null };
export const instanceNameKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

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
  const matches = name === undefined ? rows : rows.filter((row) => instanceNameKey(row.name) === instanceNameKey(name));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new NotFoundException(`${where} has no instance${name === undefined ? '' : ` named "${name}"`}.`);
  const names = matches.map((row) => (row.name ? `"${row.name}"` : 'one without a name')).join(', ');
  throw new BadRequestException(`${where} has ${matches.length} instances (${names}): say which one by its name.`);
}

/** The refusal of a company named by a person who does not read the companies, as the deployments of the Relations tab (whether it exists or not). */
export const companiesRightRequired = () => moduleRightRequired('companies', 'reader',
  'The companies a deployment serves are read with the right on companies (Master data, reader level), which this person does not have: nothing was prepared.');

/**
 * An end of a binding as the model names it: an application; its deployment by its name or label, or
 * by a company it serves (as `update_entity_relations` designates a deployment); in an environment,
 * the instance's when left out.
 */
export type InterfaceDeploymentEnd = { application: string; environment?: string; deployment?: string; company?: string };
export type ResolvedDeployment = AiDeploymentCardPieces & { id: string; application: string };

/**
 * The deployments of `ends`, read once for all their applications: each application by its reference
 * or exact name (in the person's reach), then its deployment in the environment. None or several:
 * refused with their labels as the assistant writes them, the companies for a person who reads them
 * only; deployments that only their companies tell apart are not designated without that right.
 */
export async function resolveInterfaceDeployments(
  context: AiExecutionContextWithManager, records: AiBusinessRecordMutationSupportService, readsCompanies: boolean,
  ends: InterfaceDeploymentEnd[], environment: string,
): Promise<ResolvedDeployment[]> {
  if (!readsCompanies && ends.some((end) => end.company)) throw companiesRightRequired();
  const applications = new Map<string, { id: string; label: string }>();
  for (const ref of new Set(ends.map((end) => end.application))) applications.set(ref, await records.resolveRecordReference(context, 'applications', ref));
  const companies = new Map<string, { id: string; label: string }>();
  for (const ref of new Set(ends.flatMap((end) => (end.company ? [end.company] : [])))) companies.set(ref, await records.resolveRecordReference(context, 'companies', ref));
  const applicationIds = [...new Set([...applications.values()].map((row) => row.id))];
  const rows: Array<{ id: string }> = await context.manager.query(
    'SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])', [context.tenantId, applicationIds]);
  const served: Array<{ application_id: string; company_id: string }> = companies.size ? await context.manager.query(
    'SELECT application_id::text, company_id::text FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])',
    [context.tenantId, applicationIds]) : [];
  const designations = await readDeploymentDesignations(context.manager, context.tenantId, rows.map((row) => row.id));
  const deployments = [...designations.values()].map((row) => ({ ...row, label: aiDeploymentLabel(row, readsCompanies) }));
  return ends.map((end) => {
    const application = applications.get(end.application)!;
    const wanted = end.environment ?? environment;
    const said = end.deployment?.trim().toLowerCase();
    const named = deployments.filter((row) => row.application_id === application.id
      && (!said || instanceNameKey(row.name) === said || row.label.toLowerCase() === said));
    const company = end.company ? companies.get(end.company)! : null;
    const where = `${application.label} in ${wanted}${end.deployment ? ` named "${end.deployment}"` : ''}${company ? ` for ${company.label}` : ''}`;
    let found = named.filter((row) => row.environment === wanted);
    if (company) {
      const pick = deploymentOfCompany(named, { environment: wanted, companyId: company.id,
        applicationCompanyIds: served.filter((row) => row.application_id === application.id).map((row) => row.company_id) });
      found = pick.kind === 'one' ? [pick.deployment] : pick.kind === 'tie' ? pick.candidates : [];
    }
    if (!found.length) throw new NotFoundException(`No deployment of ${where}.`);
    if (found.length > 1) {
      const labels = found.map((row) => row.label);
      if (new Set(labels).size < labels.length) {
        throw new BadRequestException(`${found.length} deployments of ${where} are told apart only by the companies they serve, which this person `
          + 'does not read: nothing was prepared. The binding is made on the Environments tab of the interface.');
      }
      throw new BadRequestException(`${found.length} deployments of ${where}: ${labels.join('; ')}. Ask the person which one, then name it by its `
        + `name or label (deployment)${readsCompanies ? ' or by a company it serves (company)' : ''}; nothing was prepared.`);
    }
    const [row] = found;
    return {
      id: row.id, application: application.label, environment: row.environment, name: row.name,
      companies: readsCompanies ? row.companies.map((item) => item.name) : null, shared: readsCompanies && row.shared, alone: row.alone,
    };
  });
}
