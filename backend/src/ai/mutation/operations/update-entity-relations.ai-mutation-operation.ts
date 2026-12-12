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
  AI_RELATION_BUSINESS_RESOURCES,
  AI_RELATION_ENTITY_TYPES,
  AiRelationMutationSupportService,
  AiUpdateEntityRelationsInput,
  getAiRelationBusinessResource,
} from '../ai-relation-mutation-support.service';
import { AiWriteLanguage } from '../../ai-write-texts';

const UpdateEntityRelationsInputSchema = z.object({
  entity_type: z.enum(AI_RELATION_ENTITY_TYPES)
    .describe('The source entity family whose relations should be updated.'),
  ref: z.string().trim().min(1)
    .describe('Exact source record reference. Use a UUID from a previous tool result, or an exact business reference/name when unique.'),
  relation: z.string().trim().min(1)
    .describe('The supported relation name for the selected entity type, such as companies, contacts, owners, links, projects, assets, budget_lines or a site\'s sub_locations.'),
  add: z.array(z.unknown()).optional()
    .describe('Relation entries to add. Simple relations accept strings or objects with ref/id; role-bearing relations accept objects with role/owner_type and contact/user/asset refs. A contact of a supplier, a contract or a budget line is { contact_ref: its CTCT-n reference, email or name, role: the role the person said, by its name or its code }. When the person said no role, call this tool without one and relay the question its refusal gives, with the names it gives: never choose a role for them and never list the roles yourself. An application\'s deployment (relation deployments) is { environment, name, companies, lifecycle, base_url, sso_enabled, mfa_supported, region, zone, notes } to create one, or its designation and the fields to change: { deployment_id }, { deployment: its label or name }, { environment, company } (the deployment of that company there) or { environment, deployment_name }. companies is the whole list of the companies it serves, by name or COMP-n, among the application\'s; shared: true makes it serve every company of the application; a new deployment without companies is shared. A server assignment names its deployment the same way.'),
  remove: z.array(z.unknown()).optional()
    .describe('Relation entries to remove. Use the same reference shape as add, or an existing link/sub-location/assignment id where applicable. A deployment to delete is { deployment_id }.'),
});

@Injectable()
export class UpdateEntityRelationsAiMutationOperation implements AiMutationOperation<AiUpdateEntityRelationsInput> {
  readonly toolName = 'update_entity_relations' as const;
  readonly description = 'Create a preview to add or remove links/relationships for one business object without mutating the linked records. Requires explicit user approval before execution.';
  readonly inputSchema = UpdateEntityRelationsInputSchema;
  readonly inputSummary = {
    entity_type: `One of ${AI_RELATION_ENTITY_TYPES.join(', ')}.`,
    ref: 'Exact source record reference. Prefer UUIDs from prior tool results internally; use exact business references/names when unique.',
    relation: 'Supported relation for the source entity. Query details first if unsure.',
    add: 'Optional array of entries to add. Simple relations accept exact refs; role-bearing relations use objects with ref/contact_ref/user_ref/asset_ref plus role or owner_type. The contacts of suppliers, contracts and budget lines take the role the person said; without one, call the tool without a role and relay its question.',
    remove: 'Optional array of entries to remove. Use exact refs or existing link/sub-location/assignment ids where relevant.',
  };
  readonly businessResource = 'applications';
  readonly businessResources = AI_RELATION_BUSINESS_RESOURCES;
  readonly writePreview = {
    entity_type: 'entity_relation',
    fields: this.support.getSupportedRelationDescriptions(),
    reversible: true,
    prompt_hint: 'Use `update_entity_relations` for Tier 2 relationship/link writes. Set `entity_type`, `ref`, one `relation`, and add/remove arrays. Do not use this to change fields on linked records. Query the source detail first so relation names and current links are clear. This only creates a preview and still requires explicit approval. Executed relation previews can be undone through `undo_preview` when the previous relation set is still applicable. '
      + 'Detaching a contact from a supplier, a contract or a budget line ("retire le contact CTCT-4 du fournisseur SUP-2", "remove contact CTCT-4 from contract CTR-3") is a `remove` on the record\'s `contacts` relation: only the link goes, the contact stays as it is; never deactivate or edit the contact for it. '
      + 'The `companies` and `departments` of an application: the companies come first, and a department is chosen among the departments of the application\'s companies. '
      + 'Adding a department adds its company; removing a company removes its departments; a company without a chosen department counts whole. '
      + 'Removing a company of an application leaves nothing behind: an interface of the application whose restriction names that company, when the company is then a company of neither of its applications, loses it, and is deleted when it was its only company. '
      + 'The card lists those interfaces (and what a deleted one takes with it), the approval runs them all, and such a card cannot be undone; deleting an interface needs the administrator level on applications, otherwise the card is refused. '
      + 'An application of the whole group ("Whole group": every company, those created later too) is set or cleared with `update_business_record` (field `all_companies`). Cleared, the application keeps no company and no department, as on its page (the card lists them, with the interfaces that lose a company); then add the companies wanted with this relation. Removing one of its companies ends the whole group and keeps the others. '
      + 'The `companies` of an interface (entity_type `interfaces`) are its restriction: empty, its companies are computed from its applications (those common to both, else those of both); '
      + 'a company of the restriction must be a company of its source or target application, otherwise the card is refused. Removing every company of the restriction goes back to the computed companies. '
      + 'An application\'s deployments are its `deployments` relation (entity_type `applications`), one deployment per call. An environment may hold several deployments: one per set of companies served, or told apart by a name; a deployment without companies is shared and serves every company of the application, those added later too. '
      + '`add` `{ environment, name, companies, lifecycle, ... }` creates one in an environment of prod, pre_prod, qa, test, dev, sandbox (companies: the companies it serves, among the application\'s; none for a shared one). '
      + '`add` with a designation and the fields to change changes one: `{ deployment_id }` (its environment may change then), `{ deployment: "<its label or name>" }`, `{ environment, company }` for "the production of company A" (the deployment of that company there, the one serving it with the fewest companies), or `{ environment, deployment_name }`; `name` renames it, `companies` replaces the whole list of its companies, `shared: true` makes it shared. '
      + 'When several deployments answer a designation, the refusal lists their labels: ask the person which one, then name it by its deployment_id. `remove` with a designation deletes it. Read the application first (get_entity_detail): its `deployments` give each deployment\'s id, name, companies and label. '
      + '"Remove company X from deployment Y" changes the companies of the deployment: `add` with its designation and `companies`, the whole list without X; it never changes its lifecycle, status or name. '
      + 'Removing a company from a deployment deletes the interface bindings it would no longer serve: the card lists them, the approval runs them, and such a card cannot be undone. '
      + 'Removing its last company (`companies: []`) deletes the deployment, as `remove` does for a deployment that serves companies: its server assignments and interface bindings go with it, counted on the card, and such a card cannot be undone. '
      + 'A shared deployment still used by servers or bindings is not deleted: the refusal says what to remove first. The card names the deployment by its label and each field it changes. '
      + 'The same holds for an interface\'s `companies`: a restriction that leaves bindings without a deployment of its companies deletes them, listed on the card. '
      + 'A server of an application (`asset_assignments`, "add this server to the production of company A") names its deployment the same way: `deployment_id`, `deployment`, `environment` with `company` or `deployment_name`, or `environment` while one deployment only is in it. '
      + 'Removing a sub-location from a site ("retire le sous-site S1 du site LOC-3", "remove sub-location S1 from site LOC-3") is a `remove` of `{ name }` on the site\'s `sub_locations` relation (entity_type `locations`), and adding one is an `add` of `{ name }` there: the card names the assets it leaves without a sub-location.',
  };

  constructor(private readonly support: AiRelationMutationSupportService) {}

  resolveBusinessResource(params: { input?: AiUpdateEntityRelationsInput; preview?: AiMutationPreview }): string {
    return getAiRelationBusinessResource(
      params.input?.entity_type ?? params.preview?.target_entity_type,
      params.input?.relation ?? params.preview?.mutation_input?.relation,
    );
  }

  prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: AiUpdateEntityRelationsInput,
  ): Promise<AiPreparedMutationPreview> {
    return this.support.prepareUpdatePreview(context, input);
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    return this.support.presentPreview(preview, language);
  }

  executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    return this.support.executePreview(context, preview);
  }

  prepareReversePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    return this.support.prepareReversePreview(context, preview);
  }
}
