import { BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { readDeploymentDesignations, type DeploymentDesignation } from '../../app-instances/deployment-designation';
import { deploymentOfCompany } from '../../app-instances/deployment-label';
import { codedErrorOf } from '../../applications/application-rules';
import { moduleRightRequired } from '../../auth/module-right-required';
import { Features } from '../../config/features';
import type { InterfaceChangeBlocker, InterfaceInstanceChangePreview } from '../../interface-bindings/interface-instance-commands.service';
import type { PathBindingEnvironments } from '../../interface-bindings/interface-path-rule';
import type { InterfaceChangesService } from '../../interface-changes/interface-changes.service';
import { readCrossReadAccess } from '../../interface-connection-links/connection-link-usages';
import { readEffectiveLegs } from '../../interfaces/interface-usage-read';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { aiDeploymentLabel, type AiDeploymentCardPieces } from '../ai-deployment-read';
import type { AiMutationPreview } from '../ai-mutation-preview.entity';
import type { AiPolicyService } from '../ai-policy.service';
import {
  DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE, INTERFACE_CHANGE_OFF_MESSAGE, INTERFACE_CHANGE_READ_RIGHT_MESSAGE, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_CHANGE_RIGHT_MESSAGE,
  INTERFACE_CHANGE_STALE_MESSAGE, INTERFACE_ROUTE_SCREEN_MESSAGE, interfaceRefusalReasonText, PREVIEW_DATA_BUSY_MESSAGE, unnamedInstanceText,
  type AiInterfaceDeleteSharing, type InterfaceRefusalKind,
} from '../ai-write-texts';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiBusinessRecordMutationSupportService } from './ai-business-record-mutation-support.service';
import { readSharedConfigUsages } from './ai-delete-mutation-support.service';
import { readInterfaceInstanceTitles } from './ai-interface-instance-titles';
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

/** A contributor may read some connections without being allowed to see them from an interface.
 * At approval, after the locks, obtain a fresh reader as well as a fresh scope. */
export async function canNameInterfaceConnections(policy: AiPolicyService, context: AiExecutionContextWithManager, reader?: InterfaceUsageReader) {
  return await policy.canReadEntityType(context, 'connections', context.manager)
    && (await readCrossReadAccess(context.manager, reader ?? await interfaceChangeReader(policy, context))).infrastructure;
}

/** What a card keeps of the server's preview to say, at its approval, what differs: each binding's environments. */
export type StoredInterfaceUsage = { key: string; source_environment: string | null; target_environment: string | null };

/** A binding of the card as the person may read it: its leg, and its two deployments labelled with the person's right on companies. */
export type InterfaceBlockerEnd = { step: string; source: string; target: string };

/**
 * The codes of the sharing commands (`InterfaceSharingCommandsService`, `interface-sharing-rule.ts`) the
 * gestures of `change_interface_sharing` can meet, as a blocker of the preview or a refusal: each has its
 * reason in the four languages (`ai-write-texts`), in English for the model at the card.
 */
const SHARING_REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  INTERFACE_SHARING_LEG_SHARED: 'leg_shared', INTERFACE_SHARING_LEG_PRIVATE: 'leg_private', INTERFACE_SHARING_LEG_TYPE: 'leg_type',
  INTERFACE_SHARING_WRONG_APPLICATION: 'sharing_application', INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED: 'sharing_middleware',
  INTERFACE_SHARING_MIDDLEWARE_UNKNOWN: 'middleware_unknown', INTERFACE_SHARING_CELL_MIDDLEWARE: 'cell_middleware',
  INTERFACE_SHARING_CELL_APPLICATION: 'cell_application', INTERFACE_SHARING_BINDING_SHARED: 'binding_shared', INTERFACE_SHARING_BINDING_PRIVATE: 'binding_private',
  INTERFACE_SHARING_OTHER_DEFINITION: 'other_definition', INTERFACE_SHARING_CONFIGURATION_APPLICATION: 'configuration_application',
  INTERFACE_LEG_NOT_FOUND: 'leg_gone', INTERFACE_SHARED_LEG_NOT_FOUND: 'shared_leg_gone', INTERFACE_SHARED_CONFIG_NOT_FOUND: 'shared_config_gone',
  // A half-interface created, changed or deleted for all (`change_interface_shared_definition`).
  INTERFACE_SHARED_LEG_IN_USE: 'shared_leg_in_use', INTERFACE_APPLICATION_NOT_FOUND: 'application_gone',
  // A shared configuration and its network links, created, changed or deleted for all.
  INTERFACE_SHARED_CONFIG_IN_USE: 'shared_config_in_use', INTERFACE_SHARED_LINK_TAKEN: 'shared_link_taken', INTERFACE_SHARING_LINK_PRIVATE: 'link_private',
  INTERFACE_CONNECTION_NOT_FOUND: 'connection_gone', INTERFACE_CONNECTION_LINK_NOT_FOUND: 'link_gone', INTERFACE_INTEGRATION_TOOL_NOT_FOUND: 'application_gone',
};
/** The codes of a route change (`InterfaceRouteChangeService`) besides those of the path and sharing rules, with their reasons. */
const ROUTE_REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  INTERFACE_COMPANY_OUTSIDE_APPLICATIONS: 'company_outside', INTERFACE_ROUTE_CHANGE_LEG_TYPE_ABSENT: 'route_leg_absent',
  INTERFACE_MAPPING_RULE_NOT_FOUND: 'mapping_rule_gone',
};
/** The codes of a series of interfaces (`InterfaceSeriesService`) besides those of the commands it composes, with their reasons. */
const SERIES_REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  INTERFACE_SERIES_CODE_TAKEN: 'series_code_taken', INTERFACE_SERIES_PAIR_CHANGED: 'series_pair_changed', INTERFACE_SERIES_SIDE_CHANGED: 'series_side_changed',
  INTERFACE_SERIES_SHARE_NEEDS_MIDDLEWARE: 'series_share_middleware', INTERFACE_SERIES_STEP_NEEDS_REVIEW: 'series_step_review',
  INTERFACE_SERIES_MODEL_VALUE_UNKNOWN: 'series_model_value', INTERFACE_SERIES_CONFIG_PRIVATE: 'series_config_private',
  INTERFACE_SERIES_ROW_REFUSED: 'series_row_refused', INTERFACE_SERIES_TOO_LARGE: 'series_too_large',
};
/** Refusals said at the approval only: a value the card resolved is no longer offered (at a card, it is the person's value that is refused). */
const APPROVAL_REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  catalog_value_unknown: 'catalog_value_retired', catalog_value_retired: 'catalog_value_retired', catalog_value_ambiguous: 'catalog_value_retired',
};

/** Interfaces in the order of the number of their reference (INT-2 before INT-10), then by reference, name and id. */
export function interfaceReferenceOrder(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `substring(${p}interface_reference from '[0-9]+$')::numeric NULLS LAST, ${p}interface_reference, lower(${p}name), ${p}id`;
}

/**
 * The blockers `create_instance` can meet (`InterfaceInstanceCommandsService.run`): the path rule
 * (`PATH_MESSAGES`), the cell rule of a shared leg (`definitionCellBlockers`), the older unique key
 * (`legacyTaken`) and rules I2 and I3 (`ruleBlockers`). Worded here from the code, never from the
 * server's message, which names deployments and companies without the reader's rights.
 */
const BLOCKER_SENTENCES: Record<string, (deployment: string) => string> = {
  ...Object.fromEntries(Object.entries({ ...SHARING_REFUSAL_KINDS, ...ROUTE_REFUSAL_KINDS, ...SERIES_REFUSAL_KINDS }).map(([code, kind]) => [code, () => interfaceRefusalReasonText('en', kind)])),
  INTERFACE_PATH_FOREIGN_LEG: () => 'this leg is not a leg of the interface.',
  INTERFACE_PATH_LEG_OUT_OF_ROUTE: () => 'this leg does not fit the route of the interface.',
  INTERFACE_PATH_WRONG_APPLICATION: (deployment) => `${deployment} is not a deployment of the application of its end.`,
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: (deployment) => `${deployment} is not a deployment of a middleware of the interface.`,
  INTERFACE_PATH_DUPLICATE_CELL: () => 'this leg already has a binding in this instance.',
  INTERFACE_PATH_CONTRADICTS_STEP: (deployment) => `${deployment} does not meet the transformation on the same deployment.`,
  INTERFACE_SHARING_CELL_MIDDLEWARE: (deployment) => `${deployment} is not a deployment of the middleware of the shared half-interface of this leg.`,
  INTERFACE_SHARING_CELL_APPLICATION: (deployment) => `${deployment} is not a deployment of the business application of the shared half-interface of this leg.`,
  INTERFACE_BINDING_TAKEN: () => 'another instance of this environment already has a binding on this leg.',
  INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: () => 'the companies of the instance must be among the companies of its interface.',
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: (deployment) => `${deployment} serves none of the companies of this interface: choose a deployment that serves one of them.`,
};

/** A blocker in the words of the assistant; an unknown code is said without the server's message. */
export function interfaceBlockerSentence(blocker: InterfaceChangeBlocker, end: InterfaceBlockerEnd | null): string {
  const side = blocker.params?.side === 'source' || blocker.params?.side === 'target' ? blocker.params.side : null;
  const deployment = end && side ? `the ${side} deployment "${end[side]}"` : 'a deployment';
  const sentence = BLOCKER_SENTENCES[blocker.code]?.(deployment) ?? 'a rule of the interface refuses it; the Environments tab of the interface shows why.';
  return `${end ? `${end.step}: ` : ''}${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`;
}

/**
 * How a tool words the blockers of its preview: `say`, a blocker its tool names itself (null: the sentence
 * of its code, after the leg of `endOf`); `way`, the way out said once after them.
 */
export type InterfaceBlockerWords = { say?: (blocker: InterfaceChangeBlocker) => string | null; way?: string };

/**
 * The server's preview of `command`, for a card. A preview that blocks refuses the card with its
 * reasons, each one after the leg it is about (`endOf` a binding key such as `new:0`); a refusal of
 * the preview itself is said by its kind. No message of the commands reaches the model. Any
 * command's preview (`P`), as long as it lists its blockers.
 */
export async function previewInterfaceChange<P extends { blockers: InterfaceChangeBlocker[] } = InterfaceInstanceChangePreview>(
  changes: InterfaceChangesService, reader: InterfaceUsageReader, context: AiExecutionContextWithManager,
  command: Record<string, unknown>, endOf: (key: string) => InterfaceBlockerEnd | null, words: InterfaceBlockerWords = {},
): Promise<P> {
  let preview: P;
  try {
    preview = await changes.preview({ command }, reader, { manager: context.manager }) as P;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const { code } = codedErrorOf(error);
    if (code === 'retry') throw new ConflictException('The interface changed meanwhile: prepare the card again.');
    if (code === 'MODULE_RIGHT_REQUIRED') throw error;
    const kind = code ? REFUSAL_KINDS[code] : undefined;
    throw new BadRequestException(`This change cannot be made.${kind ? ` ${interfaceRefusalReasonText('en', kind)}` : ''}`);
  }
  if (preview.blockers.length) {
    const reasons = preview.blockers.map((blocker) => words.say?.(blocker) ?? interfaceBlockerSentence(blocker,
      typeof blocker.params?.binding === 'string' ? endOf(blocker.params.binding) : null));
    throw new BadRequestException(`This change cannot be made. ${reasons.join(' ')}${words.way ? ` ${words.way}` : ''}`);
  }
  return preview;
}

export function storedInterfaceUsages(preview: InterfaceInstanceChangePreview): StoredInterfaceUsage[] {
  return preview.usages.map((row) => ({ key: row.id, source_environment: row.source_environment, target_environment: row.target_environment }));
}

/** The coded refusals of the commands, by the reason the card gives; any other code gives no reason. */
const REFUSAL_KINDS: Record<string, InterfaceRefusalKind> = {
  INTERFACE_NOT_FOUND: 'gone', INTERFACE_INSTANCE_NOT_FOUND: 'gone', INTERFACE_BINDING_NOT_FOUND: 'binding_gone',
  INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND: 'deployment',
  INTERFACE_PATH_FOREIGN_LEG: 'route', INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'route', INTERFACE_PATH_CONTRADICTS_STEP: 'route',
  INTERFACE_PATH_WRONG_APPLICATION: 'application', INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'application',
  INTERFACE_PATH_DUPLICATE_CELL: 'taken', INTERFACE_BINDING_TAKEN: 'taken',
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'companies', INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companies',
  INTERFACE_BINDING_SHARED: 'shared', INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS: 'moved',
  ...SHARING_REFUSAL_KINDS, ...ROUTE_REFUSAL_KINDS, ...SERIES_REFUSAL_KINDS,
};
/** The reason a card gives for a coded refusal or blocker of the commands, or null. */
export const interfaceRefusalKind = (code: string | null | undefined): InterfaceRefusalKind | null => (code && REFUSAL_KINDS[code]) || null;

/** The card no longer holds (`assertCardHolds` of an operation): nothing is written, the card says the data changed. */
export const staleInterfaceCard = () => new AiPreviewExecutionRefusal(INTERFACE_CHANGE_STALE_MESSAGE, { interface_change_refusal: { kind: 'stale' } });
/** The leg of the card's binding became shared since the card: it is changed on the Environments tab. */
export const sharedInterfaceCard = () => new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: 'shared' } });
/**
 * A binding of the interface without its instance: an older writer's row the commands' cleanup would
 * give an instance, created or chosen, that no card says. Refused at the card (`card`) and, under the
 * locks, at the approval: the data changed. One statement.
 */
export async function assertNoUnparentedBinding(context: AiExecutionContextWithManager, interfaceId: string, card: boolean): Promise<void> {
  const [row] = await context.manager.query(
    'SELECT 1 FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND interface_instance_id IS NULL LIMIT 1', [context.tenantId, interfaceId]);
  if (!row) return;
  if (card) throw new ConflictException('The interface changed meanwhile: prepare the card again.');
  throw staleInterfaceCard();
}

/** The right to read the companies or connections the card writes or names, lost since the card. */
export const readRightInterfaceCard = () => new AiPreviewExecutionRefusal(INTERFACE_CHANGE_READ_RIGHT_MESSAGE, { interface_change_refusal: { kind: 'read_right' } });

/**
 * Applies the card's command with its fingerprint, the assistant as the source of the history and the
 * card as its operation reference. `assertCardHolds` runs first, in the same refusals: what the card
 * shows that the server's fingerprint does not cover. A 409 (state changed, confirmation) and a coded
 * refusal become an `AiPreviewExecutionRefusal` whose message is fixed and whose
 * `interface_change_refusal` the card words; a 409 `retry` (a concurrent change of the locked scope)
 * leaves the card pending, with the fixed "busy" sentence (failed with it outside a transaction); met
 * again on the next approval (the card still says "busy"), it may be lasting (a binding without its
 * instance): the card fails, the data changed. Nothing was written (the approval rolls back to its savepoint).
 * A series sends its `idempotencyKey`; the command's result is returned.
 */
export async function applyInterfaceChange(
  changes: InterfaceChangesService, policy: AiPolicyService, context: AiExecutionContextWithManager, preview: AiMutationPreview,
  assertCardHolds: (reader: InterfaceUsageReader) => Promise<void>, { level = 'member', idempotencyKey }: { level?: 'member' | 'admin'; idempotencyKey?: string } = {},
): Promise<unknown> {
  const authorize = async () => {
    await policy.assertWriteAccess(context, 'applications', context.manager, { level });
    return interfaceChangeReader(policy, context);
  };
  const initial = await authorize();
  const { command, fingerprint } = (preview.mutation_input ?? {}) as { command?: Record<string, unknown>; fingerprint?: string };
  if (!command || typeof fingerprint !== 'string') throw new BadRequestException('Preview is missing its change.');
  try {
    await assertCardHolds(initial);
    // An approval may have waited for a writer, or for a replay of the same key. The command consumes
    // the reader's permissions as supplied, so both the policy and the reader must see committed changes.
    const reader = await authorize();
    return await changes.apply({ command, fingerprint, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) }, reader,
      { manager: context.manager, audit: buildAiMutationAudit(preview) });
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const { code } = codedErrorOf(error);
    if (code === 'retry' && preview.error_message === PREVIEW_DATA_BUSY_MESSAGE) throw staleInterfaceCard();
    if (code === 'retry') throw new AiPreviewExecutionRetry(PREVIEW_DATA_BUSY_MESSAGE);
    if (error.getStatus() === 409) {
      // Only the previews of instances list their bindings' environments; any other is said without detail.
      const usages = (error.getResponse() as { preview?: Partial<InterfaceInstanceChangePreview> }).preview?.usages;
      const after = Array.isArray(usages) ? usages : undefined;
      const before = (preview.current_values?.usages ?? []) as StoredInterfaceUsage[];
      throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_STALE_MESSAGE, {
        interface_change_refusal: { kind: 'stale', ...(after ? { differences: usageDifferences(before, after) } : {}) },
      });
    }
    if (code === 'MODULE_RIGHT_REQUIRED') throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_RIGHT_MESSAGE, { interface_change_refusal: { kind: 'right' } });
    // An uncoded refusal too: its message is the server's, never the card's.
    throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: (code && (REFUSAL_KINDS[code] ?? APPROVAL_REFUSAL_KINDS[code])) || 'other' } });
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
 * An approval that met a change only a preview makes, switch on only (off, the card fails as it does today): a
 * route change (`update_business_record`, a card prepared before its fields were refused), or the environment of
 * a deployment whose interfaces need a preview (`update_entity_relations`), in the sentence of its preparation.
 */
export function interfacePreviewRequiredMessage(error: unknown): string | null {
  if (!Features.INTERFACE_TARGET_MODEL) return null;
  const { code } = codedErrorOf(error);
  return code === 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED' ? INTERFACE_ROUTE_SCREEN_MESSAGE
    : code === 'deployment_environment_preview_required' ? DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE : null;
}


/**
 * A deployment card whose rehearsal met the move of interface instances only a preview makes (IF-D06):
 * a plain refusal for the model, switch on only; `null` keeps the error as it is.
 */
export function deploymentEnvironmentRefusal(error: unknown): BadRequestException | null {
  return Features.INTERFACE_TARGET_MODEL && codedErrorOf(error).code === 'deployment_environment_preview_required'
    ? new BadRequestException(DEPLOYMENT_ENVIRONMENT_KAD_MESSAGE) : null;
}

/** `unnamed`: its rank among the unnamed, as the tab titles it (`readInterfaceInstanceTitles`). */
type AttachmentInstance = { id: string; name: string | null; unnamed?: number };
export const instanceNameKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

/** The instances of an interface in one attachment, unnamed first. */
export function readAttachmentInstances(context: AiExecutionContextWithManager, interfaceId: string, environment: string): Promise<AttachmentInstance[]> {
  return context.manager.query(
    `SELECT id, name FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = $3
      ORDER BY lower(name) NULLS FIRST, id`, [context.tenantId, interfaceId, environment],
  );
}

/** The instances of an interface in one attachment, as its tab titles them. */
export async function readAttachmentTitles(context: AiExecutionContextWithManager, interfaceId: string, environment: string): Promise<AttachmentInstance[]> {
  const titles = await readInterfaceInstanceTitles(context.manager, context.tenantId, [interfaceId]);
  return [...titles].filter(([, row]) => row.environment === environment)
    .map(([id, row]) => ({ id, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) }));
}

/**
 * The instance the person designates in an attachment (`where`, such as "INT-31 in QA"): the only one,
 * or the one of `name`, or an unnamed one by its title ("No name 2", in any language of the cards).
 * Several left: an ambiguity said with their titles, never a choice.
 */
export function pickAttachmentInstance(rows: AttachmentInstance[], name: string | undefined, where: string): AttachmentInstance {
  const said = instanceNameKey(name);
  const titled = (row: AttachmentInstance) => !row.name && row.unnamed !== undefined
    && (['en', 'fr', 'de', 'es'] as const).some((language) => instanceNameKey(unnamedInstanceText(language, row.unnamed!)) === said);
  const matches = name === undefined ? rows : rows.filter((row) => instanceNameKey(row.name) === said || titled(row));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new NotFoundException(`${where} has no instance${name === undefined ? '' : ` named "${name}"`}.`);
  // Names that differ only by case or spaces: the exact name, spaces aside, tells them apart.
  const exact = name === undefined ? [] : matches.filter((row) => row.name?.trim() === name.trim());
  // A real name may also be the translated title of an unnamed sibling.
  if (matches.some(titled) && exact.length) throw new BadRequestException(`${where} has both a name and a title matching "${name}": rename one on the Environments tab of the interface; nothing was prepared.`);
  if (exact.length === 1) return exact[0];
  const named = matches.filter((row) => row.name);
  if (name !== undefined && named.length > 1 && new Set(named.map((row) => row.name!.trim())).size === 1) {
    throw new BadRequestException(`${where} has ${named.length} instances named "${named[0].name!.trim()}": rename one on the Environments tab of the interface; nothing was prepared.`);
  }
  const names = matches.map((row) => (row.name ? `"${row.name}"` : row.unnamed !== undefined ? `"${unnamedInstanceText('en', row.unnamed)}"` : 'one without a name')).join(', ');
  throw new BadRequestException(`${where} has ${matches.length} instances (${names}): say which one by its ${name === undefined ? '' : 'exact '}name${matches.some((row) => row.unnamed !== undefined) ? ' or title' : ''}.`);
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
    return cardDeployment(found[0], application.label, readsCompanies);
  });
}

/** Deployments as a card keeps them, by id, with their application's label (APP-n - name); one statement per kind. */
export async function readCardDeployments(context: AiExecutionContextWithManager, ids: string[], readsCompanies: boolean): Promise<Map<string, ResolvedDeployment>> {
  const designations = await readDeploymentDesignations(context.manager, context.tenantId, ids);
  const labels = new Map<string, string>((await context.manager.query(
    `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [context.tenantId, [...new Set([...designations.values()].map((row) => row.application_id))]])).map((row: { id: string; label: string }) => [row.id, row.label]));
  return new Map([...designations].map(([id, row]) => [id, cardDeployment(row, labels.get(row.application_id) ?? '?', readsCompanies)]));
}

/** A deployment as a card keeps it: its companies (and whether it is shared) for a person who reads them only. */
const cardDeployment = (row: DeploymentDesignation, application: string, readsCompanies: boolean): ResolvedDeployment => ({
  id: row.id, application, environment: row.environment, name: row.name,
  companies: readsCompanies ? row.companies.map((item) => item.name) : null, shared: readsCompanies && row.shared, alone: row.alone,
});

/** What a card names of an instance, with the person's rights on companies and on connections (Infrastructure). */
export type InstanceReadRights = { companies: boolean; connections: boolean };
export type InstanceFactsBinding = {
  id: string; leg: string; leg_id: string; shared: boolean; source: ResolvedDeployment; target: ResolvedDeployment; links: number; connections: string[] | null;
};
/**
 * An instance and its bindings as a card says them and its approval reads them again: lifecycle, the
 * companies of its restriction (null without the right), each binding with its leg, its deployments,
 * whether it is shared (a shared configuration or leg) and its private network links (connections
 * named with the right on Infrastructure only), and, for a delete (`deletes`), the shared configurations
 * its bindings use. Null when the instance is gone. One statement per kind of row, never one per binding.
 */
export async function readInstanceFacts(
  context: AiExecutionContextWithManager, interfaceId: string, instanceId: string, rights: InstanceReadRights, deletes = false,
) {
  const { manager, tenantId } = context;
  const [row] = await manager.query(
    `SELECT p.lifecycle, ARRAY(SELECT r.company_id::text FROM interface_instance_companies r
                                WHERE r.tenant_id = p.tenant_id AND r.interface_instance_id = p.id ORDER BY 1) AS company_ids,
            ARRAY(SELECT c.name FROM interface_instance_companies r JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
                   WHERE r.tenant_id = p.tenant_id AND r.interface_instance_id = p.id ORDER BY lower(c.name), c.id) AS companies,
            COALESCE((SELECT json_agg(json_build_object('id', b.id, 'leg', b.interface_leg_id, 'source', b.source_instance_id,
                        'target', b.target_instance_id, 'shared', b.shared_config_id IS NOT NULL OR b.shared_leg_id IS NOT NULL,
                        'connections', ARRAY(SELECT k.connection_id FROM interface_connection_links k
                                              WHERE k.tenant_id = b.tenant_id AND k.interface_binding_id = b.id ORDER BY k.connection_id, k.id))
                        ORDER BY b.created_at, b.id)
                        FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id), '[]') AS bindings
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = $2 AND p.interface_id = $3`, [tenantId, instanceId, interfaceId]);
  if (!row) return null;
  const bindings = row.bindings as Array<{ id: string; leg: string; source: string; target: string; shared: boolean; connections: string[] }>;
  const legs = new Map((await readEffectiveLegs(manager, tenantId, [interfaceId])).map((leg) => [leg.id, leg]));
  const designations = await readDeploymentDesignations(manager, tenantId, bindings.flatMap((binding) => [binding.source, binding.target]));
  const applicationIds = [...new Set([...designations.values()].map((item) => item.application_id))];
  const connectionIds = [...new Set(bindings.flatMap((binding) => binding.connections))];
  const labels = new Map<string, string>((await manager.query(
    `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT id::text, concat_ws(' - ', connection_reference, name) FROM connections WHERE tenant_id = $1 AND id = ANY($3::uuid[])`,
    [tenantId, applicationIds, rights.connections ? connectionIds : []])).map((item: { id: string; label: string }) => [item.id, item.label]));
  const end = (id: string) => {
    const designation = designations.get(id.toLowerCase());
    return designation ? cardDeployment(designation, labels.get(designation.application_id) ?? '?', rights.companies)
      : { id, application: '?', environment: '?', name: null, companies: null, shared: false, alone: true };
  };
  const sharing: Pick<AiInterfaceDeleteSharing, 'configs_kept' | 'configs_unused'> = deletes
    ? await readSharedConfigUsages(context, 'interface_instance_id', instanceId) : { configs_kept: [], configs_unused: [] };
  return {
    lifecycle: String(row.lifecycle), company_ids: row.company_ids as string[], companies: rights.companies ? (row.companies as string[]) : null, ...sharing,
    // In the order of the route, as the tab shows them.
    bindings: bindings.sort((a, b) => Number(legs.get(a.leg)?.order_index ?? 0) - Number(legs.get(b.leg)?.order_index ?? 0)).map((binding): InstanceFactsBinding => {
      const leg = legs.get(binding.leg);
      return { id: binding.id, leg: leg?.leg_type ?? '?', leg_id: binding.leg, shared: binding.shared || !!leg?.shared_leg_id, source: end(binding.source), target: end(binding.target),
        links: binding.connections.length, connections: rights.connections ? binding.connections.map((id) => labels.get(id) ?? '?') : null };
    }),
  };
}
export type InstanceFacts = NonNullable<Awaited<ReturnType<typeof readInstanceFacts>>>;

/**
 * The instances of the interface without a binding, which the commands' cleanup (`lockInterfaceInstances`)
 * removes with any write, as the tab titles them; `except`: the one the write gives a binding or removes itself.
 */
export async function readOrphanInstances(context: AiExecutionContextWithManager, interfaceId: string, except: string | null) {
  const rows: Array<{ id: string }> = await context.manager.query(
    `SELECT p.id::text AS id FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2
        AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)`,
    [context.tenantId, interfaceId]);
  const titles = await readInterfaceInstanceTitles(context.manager, context.tenantId, [interfaceId]);
  const ids = new Set(rows.map((row) => row.id).filter((id) => id !== except));
  return [...titles].filter(([id]) => ids.has(id))
    .map(([id, row]) => ({ id, environment: row.environment, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) }));
}

/**
 * How many connections go back to manual risk once these bindings, or these shared configurations (`owner`), and their
 * links are removed (`followConnectionRiskModes`).
 */
export async function readRiskModeReturns(
  context: AiExecutionContextWithManager, ids: string[], owner: 'interface_binding_id' | 'shared_config_id' = 'interface_binding_id',
): Promise<number> {
  if (!ids.length) return 0;
  const [row] = await context.manager.query(
    `SELECT count(*)::int AS n FROM connections c WHERE c.tenant_id = $1 AND c.risk_mode = 'derived'
        AND EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = $1 AND l.connection_id = c.id AND l.${owner} = ANY($2::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = $1 AND l.connection_id = c.id
                         AND (l.${owner} IS NULL OR l.${owner} <> ALL($2::uuid[])))`, [context.tenantId, ids]);
  return Number(row?.n ?? 0);
}

/** The deployments of a card as their labels read them now (companies with the card's right): any difference refuses. */
export async function readDeploymentPieces(context: AiExecutionContextWithManager, ids: string[], readsCompanies: boolean) {
  const designations = await readDeploymentDesignations(context.manager, context.tenantId, ids);
  return ids.map((id) => {
    const designation = designations.get(id.toLowerCase());
    if (!designation) return null;
    const { application: _application, ...pieces } = cardDeployment(designation, '', readsCompanies);
    return pieces;
  });
}
