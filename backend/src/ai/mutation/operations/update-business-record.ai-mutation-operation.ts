import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiExecutionContextWithManager } from '../../ai.types';
import {
  AiMutationOperation,
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from '../ai-mutation-operation.types';
import {
  AI_BUSINESS_RECORD_BUSINESS_RESOURCES,
  AI_BUSINESS_RECORD_ENTITY_TYPES,
  AiBusinessRecordMutationSupportService,
  AiUpdateBusinessRecordInput,
  getAiBusinessRecordBusinessResource,
} from '../ai-business-record-mutation-support.service';
import { AiWriteLanguage } from '../../ai-write-texts';
import { accountEntryCheckWarning, ENTRY_CHECK_STORE_KEY, entryCheckWarningChange } from '../ai-entry-check-warning';

const UpdateBusinessRecordInputSchema = z.object({
  entity_type: z.enum(AI_BUSINESS_RECORD_ENTITY_TYPES)
    .describe('The business entity family to update.'),
  ref: z.string().trim().min(1)
    .describe('Exact record reference. Use a UUID from a previous tool result, or an exact business reference/name when unique.'),
  fields: z.record(z.string(), z.unknown())
    .describe('Only fields to change. Unknown fields are rejected. Relation fields accept exact names, references, emails, or UUIDs from previous tool results. A budget line sets an analytics dimension with `analytics:<dimension code>` and the value name (use `analytics_value` when no dimension was named); null clears a dimension the line may change. `nature` is refused here (change the line type in the budget screen), and `contract_id` is refused on a CAPEX line. An incident status moves forward only (`open` → `in_progress` → `resolved` → `closed`); a backward move and `cancelled` need a register administrator through `change_incident_state`. `confidential: false` needs a register administrator through `set_incident_confidentiality`. Date-times are ISO 8601 with a time zone, converted into the person\'s `time_zone`. A technology changes `name`, `editor`, `family`, `lifecycle`, `hosting_type`, `description`, `notes`, `support_notes`, `replaced_by`, `cyber_criticality`, `recovery_wave`, `rto_minutes`, `rpo_minutes` and `admin_zone`; `family`, `lifecycle`, `hosting_type`, `cyber_criticality`, `recovery_wave` and `admin_zone` take a catalog code or exact label. A utility changes `name`, `editor` and `notes`. The CPE and CVE matching fields, `catalog_key`, `mode` and `vulnerability_alerts` are not written here.'),
});

@Injectable()
export class UpdateBusinessRecordAiMutationOperation implements AiMutationOperation<AiUpdateBusinessRecordInput> {
  readonly toolName = 'update_business_record' as const;
  readonly description = 'Create a preview to update selected scalar/status/planning fields on one workflow or financial business record: application, asset, contract, project, request, interface, connection, incident, technology, utility, or budget line (OPEX or CAPEX). Requires explicit user approval before execution.';
  readonly inputSchema = UpdateBusinessRecordInputSchema;
  readonly inputSummary = {
    entity_type: `One of ${AI_BUSINESS_RECORD_ENTITY_TYPES.join(', ')}.`,
    ref: 'Exact record reference. Prefer UUIDs from prior tool results internally; use exact business references/names when unique.',
    fields: 'Only fields to change. Unknown fields are rejected; no-op updates are rejected. Relation fields accept exact names/references/emails or UUIDs returned by prior tools. Budget line analytics dimensions: `analytics:<dimension code>` with the value name, or `analytics_value` when no dimension was named; null clears a dimension the line may change; `nature` is refused and `contract_id` is refused on a CAPEX line. An incident status only moves forward; `cancelled` and a backward move are refused, as is `confidential: false`; date-times are ISO with a time zone.',
  };
  readonly businessResource = 'applications';
  readonly businessResources = AI_BUSINESS_RECORD_BUSINESS_RESOURCES;
  readonly writePreview = {
    entity_type: 'business_record',
    fields: this.support.getWritableFieldDescriptions(undefined, 'update'),
    reversible: true,
    prompt_hint: 'Use `update_business_record` for Tier 3 workflow/status fields, incident fields and status, and Tier 4 budget line scalar/planning fields. Set `entity_type`, identify one record with `ref`, and put only changed fields in `fields`. Query first when references are ambiguous. A budget line sets or changes a value on an analytics dimension with `analytics:<dimension code>` and the value name (when the person gives only a value, use `analytics_value` and ask which dimension if several match), or null to clear a dimension the line may change (the value of a `required` dimension can be changed, not cleared); a missing value must be created first, only on request. Never change `nature` here: that is the budget screen\'s change-type action. `contract_id` is refused on a CAPEX line. An incident status moves forward only (`open` → `in_progress` → `resolved` → `closed`): `cancelled`, a backward move and `confidential: false` are refused; the journal and the links have their own tools (`add_incident_note`, `update_incident_links`), and reopening, cancelling and lifting the confidentiality need a register administrator (`change_incident_state`, `set_incident_confidentiality`). Date-times are ISO 8601 with a time zone, converted into the person\'s `time_zone`. A closure freezes the record (only an administrator reopens it), so the card warns before approval. This only creates a preview and still requires explicit approval. Executed update previews can be undone through `undo_preview` when the previous values are still applicable; a status or confidentiality change of an incident cannot. A technology\'s versions, links, people, web links and alert setting have their own tools (`update_technology_versions`, `update_technology_links`, `update_technology_people`, `update_technology_web_links`, `set_technology_vulnerability_alerts`); those for versions, links and alerts take a utility too. The type of a software changes with `change_software_type`, and the software an application is with `set_application_software`.',
  };

  constructor(private readonly support: AiBusinessRecordMutationSupportService) {}

  resolveBusinessResource(params: { input?: AiUpdateBusinessRecordInput; preview?: AiMutationPreview }): string {
    return getAiBusinessRecordBusinessResource(params.input?.entity_type ?? params.preview?.target_entity_type);
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: AiUpdateBusinessRecordInput,
  ): Promise<AiPreparedMutationPreview> {
    return withAccountEntryCheck(context, await this.support.prepareUpdatePreview(context, input));
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const presentation = this.support.presentPreview(preview, language);
    const warning = entryCheckWarningChange(preview.current_values, preview.status, language);
    return Object.keys(warning).length > 0 ? { ...presentation, changes: { ...presentation.changes, ...warning } } : presentation;
  }

  executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    return this.support.executePreview(context, preview);
  }

  async prepareReversePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    return withAccountEntryCheck(context, await this.support.prepareReverseUpdatePreview(context, preview));
  }
}

/**
 * A budget line moved onto an account that expects quantity and price, with amounts not built so,
 * or on such an account given an end of validity that brings back a year with them: the card warns
 * that the line will be to check, reading the account and the end the card writes. Other
 * changes and families as they are.
 */
async function withAccountEntryCheck(context: AiExecutionContextWithManager, prepared: AiPreparedMutationPreview): Promise<AiPreparedMutationPreview> {
  const fields = prepared.mutationInput?.fields as Record<string, unknown> | undefined;
  if (prepared.targetEntityType !== 'budget_lines' || !prepared.targetEntityId || !fields) return prepared;
  const accountGiven = typeof fields.account_id === 'string';
  const endGiven = Object.prototype.hasOwnProperty.call(fields, 'disabled_at');
  if (!accountGiven && !endGiven) return prepared;
  const warning = await accountEntryCheckWarning(context.manager, context.tenantId, prepared.targetEntityId, {
    ...(accountGiven ? { accountId: fields.account_id } : {}),
    ...(endGiven ? { endOfValidity: fields.disabled_at ?? null } : {}),
  });
  return warning ? { ...prepared, currentValues: { ...(prepared.currentValues ?? {}), [ENTRY_CHECK_STORE_KEY]: warning } } : prepared;
}
