import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { ItOpsSettingsService } from '../../../it-ops-settings/it-ops-settings.service';
import { RECORD_KINDS, SOFTWARE_KINDS, type SoftwareKind } from '../../../technologies/software-kind';
import {
  SoftwareTypeChangeService,
  type TypeChangeItem,
  type TypeChangeOpts,
  type TypeChangePreview,
  type TypeChangeRefusal,
  type TypeChangeResult,
} from '../../../technologies/software-type-change.service';
import { SOFTWARE_TYPE_LABELS } from '../../ai-code-names';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import { softwareCardText } from '../../ai-software-type-texts';
import { AiWriteLanguage, escapeMarkdownLabel, previewSummaryText, quoted, writeActionText } from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { resolveAiIncidentViewer } from '../../query/ai-query-scope.util';
import { assertKnownKeys } from '../ai-known-keys';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal } from '../ai-mutation-operation.types';
import { AiTechnologyMutationSupportService } from '../ai-technology-mutation-support.service';

const TOOL = 'change_software_type';
const ITEMS_MAX = 50;

const RECORD = z.object({
  ref: z.string().trim().min(1).max(200).describe('TEC-n, UTI-n or APP-n, the UUID, or the exact name.'),
  type: z.enum(SOFTWARE_KINDS as unknown as [SoftwareKind, ...SoftwareKind[]]).optional()
    .describe('Its type now, when several records have this name.'),
}).strict();

export const ChangeSoftwareTypeInputSchema = z.object({
  records: z.array(RECORD).min(1).max(ITEMS_MAX).describe('The records whose type changes.'),
  to: z.enum(SOFTWARE_KINDS as unknown as [SoftwareKind, ...SoftwareKind[]]).describe('The new type.'),
  family: z.string().trim().min(1).max(100).optional()
    .describe('Technology family, by code or label, when an application becomes a technology. The person chooses it.'),
  application: z.string().trim().min(1).max(200).optional()
    .describe('APP-n, the UUID or the exact name of the application that one record becoming an application merges into, when they are the same product under two names (`software.same_product` of the application). Useless when they have the same name.'),
}).strict();

type ChangeSoftwareTypeInput = z.infer<typeof ChangeSoftwareTypeInputSchema>;
type Body = { to: SoftwareKind; items: TypeChangeItem[]; family?: string; application?: string };
type Subject = TypeChangeItem & { label: string };

const ENTITY_TYPES: Record<SoftwareKind, string> = { application: 'applications', technology: 'technologies', utility: 'utilities' };

/** Values of the record itself: there is one of each, so no count is said. */
const FIELDS: ReadonlySet<string> = new Set(['description', 'criticality', 'recovery', 'support_notes', 'notes', 'family', 'hosting_type', 'replaced_by', 'predecessor', 'history', 'former_reference']);

const labelOf = (item: { reference?: string | null; name?: string | null }) => [item.reference, item.name].filter(Boolean).join(' - ');

/** What the approval holds to: everything the card said, except the vulnerabilities, which the feeds move by themselves. */
const fingerprint = (previews: readonly TypeChangePreview[]) => JSON.stringify(previews.map(({ kept, name, ...preview }) => [
  preview.kind, preview.id, preview.reference, name, preview.new_name, preview.joins?.id ?? null, preview.adds?.versions ?? null, preview.adds?.servers ?? null, preview.joined_with.map(({ id }) => id).sort(), kept.versions, kept.servers, kept.applications,
  ...[preview.hidden, preview.moved, preview.lost].map((counts) => Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))),
  preview.unlinked.managed_documents, preview.deployments, preview.to_complete, preview.new_reference, preview.refusals, preview.undoable,
]));

/** Why a record keeps its type, in the words of the "Change type" window. */
function refusalText(language: AiWriteLanguage, refusal: TypeChangeRefusal, to: SoftwareKind): string {
  if (refusal.reason === 'other' && refusal.message) return refusal.message;
  return softwareCardText(language, `softwareType.refusals.${refusal.reason}`, {
    count: refusal.count,
    space: softwareCardText(language, `softwareType.refusals.space.${to === 'application' ? 'application' : 'record'}`),
    fields: (refusal.fields ?? []).map((field) => softwareCardText(language, `softwareType.fields.${field}`)).join(', '),
    files: (refusal.files ?? []).join(', '),
  });
}

/** The counts of several records in one line; a module the person cannot read is said without its number. */
function named(language: AiWriteLanguage, counts: ReadonlyArray<Record<string, number | null>>): string[] {
  const totals = new Map<string, number>();
  let unseen = false;
  for (const one of counts) {
    for (const [key, value] of Object.entries(one)) {
      if (value === null) unseen = true;
      else if (value > 0) totals.set(key, (totals.get(key) ?? 0) + value);
    }
  }
  return [
    ...Array.from(totals, ([key, count]) => {
      const label = softwareCardText(language, `softwareType.parts.${key}`);
      return FIELDS.has(key) ? label : softwareCardText(language, 'softwareType.counted', { label, count });
    }),
    ...(unseen ? [softwareCardText(language, 'softwareType.unseen')] : []),
  ];
}

/**
 * The type of a software: a technology, a utility or an application, one or several records at once.
 * The card says what the "Change type" window says (kept, hidden, moved, lost, to complete, refused),
 * from the same preview (`SoftwareTypeChangeService`), and the approval runs that change if nothing the
 * card said has moved since. The rights are the screen's: the infrastructure write, plus the
 * applications' to make one, and their administration to turn one into something else.
 */
@Injectable()
export class ChangeSoftwareTypeAiMutationOperation implements AiMutationOperation<ChangeSoftwareTypeInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to change the type of one or several software records: a technology, a utility or an application. The card says what each keeps, hides, moves and loses, and what refuses the change. Requires explicit user approval before execution. Turning an application into something else deletes the application and cannot be undone. A record that becomes an application joins the application that already has its name, if any; when that application already tracks the same product, the two become one: versions, servers and decisions on vulnerabilities are merged. That cannot be undone either.';
  readonly inputSchema = ChangeSoftwareTypeInputSchema;
  readonly inputSummary = {
    records: 'The records: TEC-n, UTI-n or APP-n, the UUID or the exact name, with `type` when several records have the name.',
    to: 'technology, utility or application.',
    family: 'Technology family, when an application becomes a technology.',
    application: 'The application a single record merges into, when it is the same product under another name.',
  };
  readonly businessResource = 'infrastructure';
  readonly writePreview = {
    entity_type: 'technologies',
    fields: ['software_type'],
    reversible: true,
    prompt_hint: 'Use `change_software_type` when the person wants a technology, a utility or an application to be another of these types: never create a second record and delete the first. An application is what teams use and manage, a technology is what applications depend on, a utility is a common tool installed on servers. Use it too when the same product is both an application and a technology or a utility: change the technology or the utility to `application`, and the two are merged. Pass every record in `records` and the new type in `to`. When the tool asks for a family, ask the person. Tell the person what is lost, what is refused, and when the change cannot be undone.',
  };

  constructor(
    private readonly support: AiTechnologyMutationSupportService,
    private readonly types: SoftwareTypeChangeService,
    private readonly policy: AiPolicyService,
    private readonly itOps: ItOpsSettingsService,
  ) {}

  resolveWriteFamily(): string {
    return 'technologies';
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: ChangeSoftwareTypeInput): Promise<AiPreparedMutationPreview> {
    assertKnownKeys((input ?? {}) as Record<string, unknown>, ['records', 'to', 'family', 'application'], TOOL);
    const parsed = ChangeSoftwareTypeInputSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Name the records and their new type.');
    const { records, to } = parsed.data;
    const subjects: Subject[] = [];
    for (const record of records) subjects.push(await this.resolve(context, record.ref, record.type));
    const family = parsed.data.family && to === 'technology' ? await this.family(context, parsed.data.family) : null;
    const items = subjects.map(({ kind, id }) => ({ kind, id }));
    const options = await this.options(context, [{ to, items }]);
    const target = parsed.data.application ? { application: (await this.application(context, parsed.data.application)).id } : {};
    const { items: previews } = await this.types.preview({ to, items, family: family?.code, ...target }, options);
    const accepted = previews.filter(({ refusals }) => refusals.length === 0);
    if (accepted.length === 0) {
      throw new ConflictException(`No type can change. ${previews.map((preview) => `${labelOf(preview)}: ${preview.refusals.map((refusal) => refusalText('en', refusal, to)).join(' ')}`).join(' ')}`);
    }
    if (accepted.some(({ to_complete }) => to_complete.includes('family'))) {
      throw new BadRequestException(`A technology needs a family. Ask the person which one: ${(await this.families(context)).map(({ code, label }) => `${label} (${code})`).join(', ')}.`);
    }
    const body: Body = { to, items: accepted.map(({ kind, id }) => ({ kind, id })), ...(family ? { family: family.code } : {}), ...target };
    return this.prepared([body], accepted, {
      refused: previews.filter(({ refusals }) => refusals.length > 0),
      ...(family && accepted.some(({ kind }) => kind === 'application') ? { family: family.label } : {}),
    });
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const { bodies, previews, refused, family } = this.stored(preview);
    const current = preview.current_values ?? {};
    const text = (key: string, values?: Record<string, string | number | null>) => softwareCardText(language, `softwareType.${key}`, values);
    const to = bodies[0]?.to ?? 'technology';
    const typeOf = (kind: SoftwareKind) => SOFTWARE_TYPE_LABELS[language][kind];
    const title = previews.length === 1 ? labelOf(previews[0]) : previews.map(({ reference, name }) => reference ?? name).join(', ');
    const reverse = !!preview.mutation_input?.reverse_of;
    const changes: AiMutationPreviewPresentation['changes'] = {};
    const row = (key: string, label: string, value: string, from: string | null = null, format: 'text' | 'markdown' = 'text') => {
      changes[`software_${key}`] = { label, from, to: value, format };
    };

    const kinds = (of: readonly SoftwareKind[]) => Array.from(new Set(of)).map(typeOf).join(', ');
    if (previews.length > 1) row('records', { en: 'Records', fr: 'Fiches', de: 'Einträge', es: 'Fichas' }[language], previews.map((item) => `- ${escapeMarkdownLabel(labelOf(item))}`).join('\n'), null, 'markdown');
    row('type', 'Type', bodies.length > 1 ? kinds(bodies.map((body) => body.to)) : typeOf(to), kinds(previews.map(({ kind }) => kind)));
    if (family) row('family', { en: 'Family', fr: 'Famille', de: 'Familie', es: 'Familia' }[language], family);

    // The applications that are one software become one record: what stays on it is said once.
    const records = previews.filter((item, at) => !previews.slice(0, at).some(({ id }) => item.joined_with.some((other) => other.id === id)));
    const total = (of: (item: TypeChangePreview) => number | null, from = previews) => from.reduce((n, item) => n + (of(item) ?? 0), 0);
    const leaving = previews.filter(({ kind }) => kind === 'application').length;
    const kept = [
      text('kept.versions', { count: total((item) => item.kept.versions, records) }),
      text('kept.servers', { count: total((item) => item.kept.servers, records) }),
      ...(previews.every((item) => item.kept.vulnerabilities === null) ? [] : [text('kept.vulnerabilities', { count: total((item) => item.kept.vulnerabilities, records) })]),
      ...(total((item) => item.kept.applications, records) > 0 ? [text('kept.applications', { count: total((item) => item.kept.applications, records) })] : []),
      ...(leaving || previews.some(({ adds }) => adds) ? [] : [text('kept.history')]),
    ];
    const moved = named(language, previews.map((item) => item.moved));
    const hidden = named(language, previews.map((item) => item.hidden));
    const lost = [...named(language, previews.map((item) => item.lost)), ...(leaving ? [text('lostWithApplication')] : [])];
    const deployments = total((item) => item.deployments);
    const documents = total((item) => item.unlinked.managed_documents);
    const complete = Array.from(new Set(previews.flatMap((item) => item.to_complete))).filter((key) => key !== 'family');
    const joined = previews.flatMap(({ joins, adds }) => (joins ? [{ name: labelOf(joins), same: !!adds }] : []));
    if (joined.length) {
      row('joins', text('rows.joins'), (['joins', 'joinsSame'] as const).flatMap((key) => {
        const names = joined.filter(({ same }) => same === (key === 'joinsSame')).map(({ name }) => name);
        return names.length ? [text(key, { count: names.length, names: names.join(', ') })] : [];
      }).join(' · '));
    }
    const added = (['versions', 'servers'] as const).flatMap((key) => {
      const count = total(({ adds }) => adds?.[key] ?? 0);
      return count > 0 ? [text(`kept.${key}`, { count })] : [];
    });
    if (added.length) row('adds', text('rows.adds'), added.join(', '));
    row('kept', text('rows.kept'), kept.join(', '));
    if (moved.length) row('moved', text(to === 'application' ? 'rows.movedToApplication' : 'rows.movedToRecord'), moved.join(', '));
    if (deployments) row('created', text('rows.created'), text('deployments', { count: deployments }));
    if (hidden.length) row('hidden', text('rows.hidden'), hidden.join(', '));
    if (documents) row('unfiled', text('rows.unfiled'), text('documents', { count: documents }));
    row('lost', text('rows.lost'), lost.length ? lost.join(', ') : text('nothing'));
    const together = records.filter(({ joined_with }) => joined_with.length > 0);
    if (together.length) {
      row('together', text('rows.together'), together.map(({ name, joined_with, new_reference }) => (
        text('together', { names: [name, ...joined_with.map((other) => other.name)].join(', '), reference: new_reference }))).join(' '));
    }
    const renamed = previews.filter(({ new_name }) => new_name);
    if (renamed.length) {
      row('name', text('rows.name'), previews.length === 1
        ? text('newName.one', { name: renamed[0].new_name })
        : renamed.map(({ name, new_name }) => text('newName.several', { from: name, to: new_name })).join(', '));
    }
    if (complete.length) row('to_complete', text('rows.toComplete'), complete.map((key) => text(`complete.${key}`)).join(', '));
    const [only] = previews;
    if (only) {
      row('reference', text('rows.reference'), previews.length > 1
        ? text('reference.several')
        : only.new_reference ? text(only.lost.former_reference ? 'reference.gone' : 'reference.one', { from: only.reference, to: only.new_reference }) : text('reference.new', { from: only.reference }));
    }
    if (refused.length) {
      row('refused', text('refused', { count: refused.length }).replace(/\s*:$/, ''), refused
        .map((item) => `- ${escapeMarkdownLabel(labelOf(item))}: ${item.refusals.map((refusal) => escapeMarkdownLabel(refusalText(language, refusal, to))).join(' ')}`)
        .join('\n'), null, 'markdown');
    }
    const undo = leaving ? text('deletesApplication', { count: leaving }) : joined.length ? text('joinsForGood', { count: joined.length }) : previews.some(({ undoable }) => !undoable) ? text('notUndoable') : null;
    if (undo) row('undo', { en: 'Undo', fr: 'Annulation', de: 'Rückgängig machen', es: 'Deshacer' }[language], undo);

    const [verb, noun] = reverse ? ['Change back', 'Type restored'] : ['Change', 'Type changed'];
    const summary = language !== 'en'
      ? previewSummaryText(language, preview.status, writeActionText.changeSoftwareType(language, quoted(language, title)), { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${verb} the type of ${title}.`
        : preview.status === 'executed' ? `${noun}: ${title}.`
          : preview.status === 'failed' ? preview.error_message || `The type of ${title} did not change.`
            : `Change of type for ${title} ${preview.status === 'rejected' ? 'was rejected' : 'expired before approval'}.`;
    const kept_refusals = Array.isArray(current.refusals) ? current.refusals as TypeChangeRefusal[] : [];
    return {
      target: {
        entity_type: preview.target_entity_type ?? 'technologies',
        entity_id: preview.target_entity_id ?? null,
        ref: typeof current.target_ref === 'string' ? current.target_ref : null,
        title: typeof current.target_title === 'string' ? current.target_title : title,
      },
      changes,
      summary,
      ...(preview.status === 'failed' && kept_refusals.length ? { errorMessage: kept_refusals.map((refusal) => refusalText(language, refusal, to)).join(' ') } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const { bodies, previews } = this.stored(preview);
    if (bodies.length === 0) throw new BadRequestException('Preview is missing the records.');
    const options = { ...await this.options(context, bodies), audit: buildAiMutationAudit(preview) };
    const now = await this.previewsOf(bodies, options);
    if (fingerprint(now) !== fingerprint(previews)) {
      throw new ConflictException('These records changed after the preview was created. Ask for the change of type again.');
    }
    const changed: TypeChangeResult['changed'] = [];
    const undo: TypeChangeResult['undo'] = [];
    for (const body of bodies) {
      const { files, ...result } = await this.types.change(body, options);
      if (result.refused.length > 0) {
        // The approval is one change: the copies go, and the savepoint of the approval takes the records back.
        await this.types.settleFiles(files, false);
        const refusals = result.refused.flatMap((item) => item.refusals);
        throw new AiPreviewExecutionRefusal(refusals.map((refusal) => refusalText('en', refusal, body.to)).join(' '), { refusals });
      }
      // The originals are left to the storage cleanup: the transaction has not committed yet.
      changed.push(...result.changed);
      undo.push(...result.undo);
    }
    if (changed.length === 1) {
      const [only] = changed;
      preview.target_entity_type = ENTITY_TYPES[only.kind];
      preview.target_entity_id = only.id;
      preview.current_values = { ...(preview.current_values ?? {}), target_ref: only.reference, target_title: labelOf(only) };
    }
    preview.current_values = { ...(preview.current_values ?? {}), changed: changed.map(({ kind, id, reference, name }) => ({ kind, id, reference, name })), undo };
  }

  async prepareReversePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<AiPreparedMutationPreview> {
    const bodies = (Array.isArray(preview.current_values?.undo) ? preview.current_values.undo : []) as Body[];
    const changed = Array.isArray(preview.current_values?.changed) ? preview.current_values.changed : [];
    if (bodies.length === 0 || bodies.reduce((n, body) => n + body.items.length, 0) !== changed.length) {
      throw new BadRequestException('This change of type cannot be undone.');
    }
    const previews = await this.previewsOf(bodies, await this.options(context, bodies));
    const refused = previews.filter(({ refusals }) => refusals.length > 0);
    if (refused.length > 0) {
      throw new ConflictException(`This change of type cannot be undone any more. ${refused.map((item) => `${labelOf(item)}: ${item.refusals.map((refusal) => refusalText('en', refusal, bodies[0].to)).join(' ')}`).join(' ')}`);
    }
    return this.prepared(bodies, previews, { reverse_of: preview.id });
  }

  private prepared(bodies: Body[], previews: TypeChangePreview[], extra: Record<string, unknown>): AiPreparedMutationPreview {
    const [only] = previews;
    const single = previews.length === 1;
    return {
      targetEntityType: single ? ENTITY_TYPES[only.kind] : 'technologies',
      targetEntityId: single ? only.id : null,
      mutationInput: { bodies, previews, ...extra },
      currentValues: { target_ref: single ? only.reference : null, target_title: single ? labelOf(only) : previews.map(({ reference, name }) => reference ?? name).join(', ') },
    };
  }

  private stored(preview: AiMutationPreview): { bodies: Body[]; previews: TypeChangePreview[]; refused: TypeChangePreview[]; family: string | null } {
    const mutation = preview.mutation_input ?? {};
    const list = <T>(value: unknown) => (Array.isArray(value) ? value as T[] : []);
    return {
      bodies: list<Body>(mutation.bodies),
      previews: list<TypeChangePreview>(mutation.previews),
      refused: list<TypeChangePreview>(mutation.refused),
      family: typeof mutation.family === 'string' ? mutation.family : null,
    };
  }

  private async previewsOf(bodies: readonly Body[], options: TypeChangeOpts): Promise<TypeChangePreview[]> {
    const previews: TypeChangePreview[] = [];
    for (const body of bodies) previews.push(...(await this.types.preview(body, options)).items);
    return previews;
  }

  /** The rights of the screen, checked again at the approval and at the undo, and what the person reads of the links. */
  private async options(context: AiExecutionContextWithManager, bodies: ReadonlyArray<Pick<Body, 'to' | 'items'>>): Promise<TypeChangeOpts> {
    const { manager } = context;
    if (bodies.some(({ items }) => items.some(({ kind }) => kind === 'application'))) await this.policy.assertBusinessPermission(context, 'applications', 'admin', manager);
    if (bodies.some(({ to }) => to === 'application')) await this.policy.assertBusinessPermission(context, 'applications', 'member', manager);
    const reads = await this.policy.readableResources(context, ['contracts', 'budget', 'portfolio_projects', 'incidents'], manager);
    return {
      manager,
      tenantId: context.tenantId,
      userId: context.userId ?? null,
      access: { contracts: reads.has('contracts'), budget_lines: reads.has('budget'), projects: reads.has('portfolio_projects'), incidents: reads.has('incidents') },
      incidentViewer: await resolveAiIncidentViewer(context),
      mayDeleteApplications: await this.administersApplications(context),
    };
  }

  private async administersApplications(context: AiExecutionContextWithManager): Promise<boolean> {
    try {
      await this.policy.assertBusinessPermission(context, 'applications', 'admin', context.manager);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  /** One record by its reference or its name. A name several types have is asked again: it is never guessed. */
  private async resolve(context: AiExecutionContextWithManager, ref: string, type?: SoftwareKind): Promise<Subject> {
    if (/^APP-\d+$/i.test(ref) || type === 'application') return this.application(context, ref);
    const missing = (error: unknown) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    };
    const record = await this.support.resolveTechnology(context, ref, type ? [type] : RECORD_KINDS).catch((error) => {
      if (type || /^(?:TEC|UTI)-\d+$/i.test(ref)) throw error;
      return missing(error);
    });
    const byReference = /^(?:TEC|UTI)-\d+$/i.test(ref);
    const application = type || byReference || !(await this.policy.canReadEntityType(context, 'applications', context.manager))
      ? null
      : await this.application(context, ref).catch(missing);
    if (record && application) {
      throw new BadRequestException(`"${ref}" is the name of ${record.label} and of ${application.label}. Ask the person which one, then pass its reference.`);
    }
    if (record) return { kind: record.kind, id: record.id, label: record.label };
    if (application) return application;
    throw new NotFoundException(`No technology, utility or application "${ref}" was found.`);
  }

  private async application(context: AiExecutionContextWithManager, ref: string): Promise<Subject> {
    await this.support.assertApplicationRead(context);
    const { id, label } = await this.support.resolveApplication(context, await this.support.writeOptions(context), ref);
    return { kind: 'application', id, label };
  }

  private async families(context: AiExecutionContextWithManager): Promise<Array<{ code: string; label: string }>> {
    const settings = await this.itOps.getSettings(context.tenantId, { manager: context.manager });
    return (settings.technologyFamilies ?? []).filter(({ code, deprecated }) => code !== 'operating_system' && deprecated !== true).map(({ code, label }) => ({ code, label }));
  }

  private async family(context: AiExecutionContextWithManager, wanted: string): Promise<{ code: string; label: string }> {
    const families = await this.families(context);
    const key = wanted.trim().toLowerCase();
    const found = families.find(({ code, label }) => code.toLowerCase() === key || label.toLowerCase() === key);
    if (!found) throw new BadRequestException(`Unknown family "${wanted}". One of: ${families.map(({ code, label }) => `${label} (${code})`).join(', ')}.`);
    return found;
  }
}
