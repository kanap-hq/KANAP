import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { INSTALLED_VERSION_MAX } from '../../../technologies/installed-version';
import { TechnologyLinksService } from '../../../technologies/technology-links.service';
import {
  ApplicationSoftwareService,
  type ApplicationSoftware,
  type ApplicationSoftwareChoice,
  type ApplicationSoftwareOpts,
  type ApplicationSoftwareTarget,
} from '../../../applications/services/application-software.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { softwareCardText } from '../../ai-software-type-texts';
import { AiWriteLanguage, escapeMarkdownLabel, previewSummaryText, quoted, writeActionText } from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { resolveAiParticipationAccessScope } from '../../query/ai-query-scope.util';
import { assertKnownKeys } from '../ai-known-keys';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { AiTechnologyMutationSupportService } from '../ai-technology-mutation-support.service';

const TOOL = 'set_application_software';

const VERSION = z.object({
  server: z.string().trim().min(1).max(200).optional()
    .describe('Deployment server of the application, by AST-n reference or exact name. Left out: the application itself, when it has no server.'),
  version: z.string().trim().min(1).max(INSTALLED_VERSION_MAX).nullable()
    .describe('The version installed there, as the person says it; it takes the place of the former one. null removes it. Never guess it.'),
}).strict();

export const SetApplicationSoftwareInputSchema = z.object({
  application: z.string().trim().min(1).describe('The application: its APP-n reference or its exact name.'),
  software: z.string().trim().min(1).max(200).nullable().optional()
    .describe('The software this application is, by its exact product name (another application already follows it, the Kadratis catalog has it, or CVE.org publishes it). null stops the tracking, or takes back "developed in house".'),
  publisher: z.string().trim().min(1).max(200).optional()
    .describe('Publisher of that software, to choose between several of the same name, or to record with `as_typed`.'),
  as_typed: z.boolean().optional()
    .describe('true to track the software under this name although nothing publishes it. Only when the person agrees.'),
  in_house: z.literal(true).optional()
    .describe('true when the application is developed in house: nothing is published under its name.'),
  alerts: z.boolean().optional().describe('Whether its software raises vulnerability alerts.'),
  versions: z.array(VERSION).min(1).max(100).optional().describe('The versions installed, one entry per server.'),
}).strict();

type SetApplicationSoftwareInput = z.infer<typeof SetApplicationSoftwareInputSchema>;

type Version = { asset_id: string | null; server: string | null; version: string };
/** What the card, the drift check and the undo compare. A suggestion is not a choice: it reads as no software. */
type State = { state: 'tracked' | 'in_house' | 'none'; software: { id: string; name: string } | null; alerts: boolean | null; versions: Version[]; shared_with: string[]; shared_with_hidden: number };
type VersionChange = { asset_id: string | null; server: string | null; from: string | null; to: string | null };
type Stored = {
  target?: ApplicationSoftwareTarget;
  target_name?: string;
  in_house?: true;
  none?: true;
  alerts?: boolean;
  versions?: VersionChange[];
  before: State;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function stateOf(read: ApplicationSoftware): State {
  const versions = read.versions.flatMap((row): Version[] => {
    const version = row.installed_version ?? row.label;
    return version ? [{ asset_id: row.asset?.id ?? null, server: row.asset?.name ?? null, version }] : [];
  });
  return {
    state: read.state === 'tracked' || read.state === 'in_house' ? read.state : 'none',
    software: read.software ? { id: read.software.id, name: read.software.name } : null,
    alerts: read.software ? read.software.vulnerability_alerts === true : null,
    versions: versions.sort((a, b) => `${a.asset_id}|${a.version}`.localeCompare(`${b.asset_id}|${b.version}`)),
    shared_with: (read.software?.shared_with ?? []).map(({ reference, name }) => [reference, name].filter(Boolean).join(' - ')),
    shared_with_hidden: read.software?.shared_with_hidden ?? 0,
  };
}

/** The applications that share the software are shown, not compared: theirs change without this one. */
const fingerprint = (state: State) => JSON.stringify([state.state, state.software?.id ?? null, state.alerts, state.versions.map(({ asset_id, version }) => [asset_id, version])]);
const sameState = (a: State, b: State) => fingerprint(a) === fingerprint(b);

/**
 * The software an application is (its Vulnerabilities tab): which one it follows, "developed in house",
 * its versions on the servers of the application and its alerts. It is written on the application, with
 * the applications' right: this software has no record of its own.
 */
@Injectable()
export class SetApplicationSoftwareAiMutationOperation implements AiMutationOperation<SetApplicationSoftwareInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to say which published software an application is (its tracked software), or that it is developed in house, and to set the versions installed on its servers and its vulnerability alerts. Requires explicit user approval before execution. The technologies and utilities an application declares are `update_technology_links`.';
  readonly inputSchema = SetApplicationSoftwareInputSchema;
  readonly inputSummary = {
    application: 'APP-n or the exact name.',
    software: 'Exact name of the software to track; null stops the tracking.',
    publisher: 'Its publisher, to choose between several of the same name.',
    as_typed: 'true to track a name nothing publishes.',
    in_house: 'true when the application is developed in house.',
    alerts: 'Whether the software raises vulnerability alerts.',
    versions: 'Versions per server: `server` and `version`, null to remove.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'applications',
    fields: ['application_software'],
    reversible: true,
    prompt_hint: 'Use `set_application_software` to track the software an application is, so that its versions, ends of support and vulnerabilities are followed: `software` with the exact product name (the `suggestion` of its detail when there is one), `in_house` true when it is developed in house, `software` null to stop. Several software of one name: ask the person, then pass `publisher`. `versions` and `alerts` change the software already tracked. A technology or a utility of the same name is another record and does not change. Leaving a software removes its versions from the application and cannot be undone.',
  };

  constructor(
    private readonly support: AiTechnologyMutationSupportService,
    private readonly software: ApplicationSoftwareService,
    private readonly links: TechnologyLinksService,
  ) {}

  resolveWriteFamily(): string {
    return 'applications';
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: SetApplicationSoftwareInput): Promise<AiPreparedMutationPreview> {
    assertKnownKeys((input ?? {}) as Record<string, unknown>, Object.keys(this.inputSummary), TOOL);
    const parsed = SetApplicationSoftwareInputSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Name the application and what changes.');
    const request = parsed.data;
    if (request.in_house && request.software !== undefined) throw new BadRequestException('Pass software or in_house, one of them.');
    if ((request.publisher || request.as_typed) && !request.software) throw new BadRequestException('publisher and as_typed go with software.');
    const application = await this.support.resolveApplication(context, await this.support.writeOptions(context), request.application);
    const options = await this.options(context);
    const read = await this.software.get(application.id, options);
    const before = stateOf(read);
    const stored: Stored = { before };

    if (request.in_house && before.state !== 'in_house') stored.in_house = true;
    if (request.software === null && before.state !== 'none') stored.none = true;
    if (request.software) {
      const choice = await this.choose(application.id, request.software, request, read, options);
      const unchanged = before.software && (choice.target.kind === 'software' ? choice.target.id === before.software.id : same(choice.name, before.software.name));
      if (!unchanged) Object.assign(stored, { target: choice.target, target_name: choice.name });
    }
    const follows = stored.target ? true : stored.none || stored.in_house ? false : before.state === 'tracked';
    if (!follows && (request.alerts !== undefined || request.versions)) {
      throw new BadRequestException(`${application.label} tracks no software: pass software with its versions or its alerts.`);
    }
    if (request.alerts !== undefined && (stored.target || request.alerts !== before.alerts)) stored.alerts = request.alerts;
    const versions = request.versions ? await this.versions(application.id, request.versions, stored.target ? [] : before.versions, options) : [];
    if (versions.length > 0) stored.versions = versions;
    if (!stored.target && !stored.in_house && !stored.none && stored.alerts === undefined && !stored.versions) {
      throw new BadRequestException(`Nothing to change: the software of ${application.label} already reads that way.`);
    }
    return this.prepared(application, stored);
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const mutation = (preview.mutation_input ?? {}) as Record<string, unknown>;
    const current = preview.current_values ?? {};
    const title = typeof current.target_title === 'string' ? current.target_title : 'APP';
    const text = (key: string, values?: Record<string, string | number | null>) => softwareCardText(language, `applicationSoftware.${key}`, values);
    const reverse = typeof mutation.reverse_of === 'string';
    const before = (mutation.before ?? {}) as State;
    const restore = mutation.restore as State | undefined;
    const said = (state: Pick<State, 'state' | 'software'>) => (state.software ? state.software.name : text(state.state === 'in_house' ? 'markInHouse' : 'untracked').replace(/\.$/, ''));
    const changes: AiMutationPreviewPresentation['changes'] = {};
    const row = (key: string, label: string, to: string, from: string | null = null, format: 'text' | 'markdown' = 'text') => {
      changes[`application_software_${key}`] = { label, from, to, format };
    };

    const chooses = !!mutation.target || !!mutation.in_house || !!mutation.none;
    const after: Pick<State, 'state' | 'software'> | null = restore
      ? (restore.state !== before.state ? restore : null)
      : !chooses ? null
        : { state: mutation.target ? 'tracked' : mutation.in_house ? 'in_house' : 'none', software: mutation.target ? { id: '', name: String(mutation.target_name ?? '') } : null };
    if (after) row('choice', text('title'), said(after), said(before));
    if (after && before.software) {
      const count = before.versions.length;
      const lines = [
        ...(count > 0 ? [text('leave', { count, name: before.software.name })] : []),
        ...(restore ? [] : [{
          en: 'This change cannot be undone.',
          fr: 'Ce changement ne pourra pas être annulé.',
          de: 'Diese Änderung lässt sich nicht rückgängig machen.',
          es: 'Este cambio no se podrá deshacer.',
        }[language]]),
      ];
      if (lines.length) row('left', { en: 'Removed', fr: 'Retiré', de: 'Entfernt', es: 'Se quita' }[language], lines.join(' '));
    }
    const yes = (value: boolean | null | undefined) => (value ? { en: 'Yes', fr: 'Oui', de: 'Ja', es: 'Sí' } : { en: 'No', fr: 'Non', de: 'Nein', es: 'No' })[language];
    const alerts = restore ? (restore.software && restore.alerts !== before.alerts ? restore.alerts : undefined) : mutation.alerts as boolean | undefined;
    if (typeof alerts === 'boolean') row('alerts', text('alerts'), yes(alerts), after || before.alerts === null ? null : yes(before.alerts));
    const versions = restore ? (restore.software ? this.differences(before.versions, restore.versions) : []) : (mutation.versions as VersionChange[] | undefined) ?? [];
    if (versions.length) {
      const none = { en: 'none', fr: 'aucune', de: 'keine', es: 'ninguna' }[language];
      row('versions', 'Versions', versions.map((entry) => (
        `- ${escapeMarkdownLabel(entry.server ?? text('noServer'))}${language === 'fr' ? ' : ' : ': '}${escapeMarkdownLabel(entry.from ?? none)} → ${escapeMarkdownLabel(entry.to ?? none)}`
      )).join('\n'), null, 'markdown');
    }
    // The software is one for all of them: its alerts and its versions on a common server are theirs too.
    const unseen = before.shared_with_hidden ?? 0;
    if (!after && (before.shared_with?.length || unseen > 0)) {
      row('shared', text('sharedWith'), [...(before.shared_with?.length ? [before.shared_with.join(', ')] : []), ...(unseen > 0 ? [text('alertsHidden', { count: unseen })] : [])].join('. '));
    }

    const summary = language !== 'en'
      ? previewSummaryText(language, preview.status, writeActionText.setApplicationSoftware(language, quoted(language, title)), { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${reverse ? 'Restore' : 'Change'} the tracked software of ${title}.`
        : preview.status === 'executed' ? `Tracked software ${reverse ? 'restored' : 'updated'} on ${title}.`
          : preview.status === 'failed' ? preview.error_message || `The tracked software of ${title} did not change.`
            : `Tracked software preview for ${title} ${preview.status === 'rejected' ? 'was rejected' : 'expired before approval'}.`;
    return {
      target: {
        entity_type: 'applications',
        entity_id: preview.target_entity_id ?? null,
        ref: typeof current.target_ref === 'string' ? current.target_ref : null,
        title,
      },
      changes,
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const id = preview.target_entity_id;
    if (!id) throw new BadRequestException('Preview is missing the application.');
    const options = { ...await this.options(context), audit: buildAiMutationAudit(preview) };
    const mutation = preview.mutation_input as unknown as Stored & { restore?: State };
    // The state is compared under the locks `set` takes, in its order.
    await this.software.hold(id, options);
    const live = stateOf(await this.software.get(id, options));
    if (!sameState(live, mutation.before)) throw new ConflictException('The tracked software of this application changed after the preview was created.');

    const wanted = mutation.restore;
    const leaves = wanted ? wanted.state !== live.state && !wanted.software : false;
    if (mutation.target) await this.software.set(id, { target: mutation.target }, options);
    else if (mutation.in_house || (leaves && wanted!.state === 'in_house')) await this.software.set(id, { in_house: true }, options);
    else if (mutation.none || leaves) await this.software.set(id, { none: true }, options);
    if (!leaves) {
      const alerts = wanted ? wanted.alerts : mutation.alerts;
      if (typeof alerts === 'boolean' && (!wanted || alerts !== live.alerts)) await this.software.setAlerts(id, alerts, options);
      await this.writeVersions(id, wanted ? this.differences(live.versions, wanted.versions) : mutation.versions ?? [], options);
    }
    const after = stateOf(await this.software.get(id, options));
    preview.current_values = { ...(preview.current_values ?? {}), after };
  }

  async prepareReversePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<AiPreparedMutationPreview> {
    const mutation = preview.mutation_input as unknown as Stored;
    const after = preview.current_values?.after as State | undefined;
    const id = preview.target_entity_id;
    if (!id || !after || !mutation?.before) throw new BadRequestException('This preview changed no tracked software.');
    if (mutation.before.software && mutation.before.software.id !== after.software?.id) {
      throw new BadRequestException('The application left its former software, whose versions were removed: this change cannot be undone. Track that software again instead.');
    }
    const live = stateOf(await this.software.get(id, await this.options(context)));
    if (!sameState(live, after)) throw new ConflictException('The tracked software of this application changed after the preview was created.');
    return {
      targetEntityType: 'applications',
      targetEntityId: id,
      mutationInput: { reverse_of: preview.id, before: live, restore: mutation.before },
      currentValues: { target_ref: preview.current_values?.target_ref ?? null, target_title: preview.current_values?.target_title ?? null },
    };
  }

  private prepared(application: { id: string; ref: string; label: string }, stored: Stored): AiPreparedMutationPreview {
    return {
      targetEntityType: 'applications',
      targetEntityId: application.id,
      mutationInput: stored as unknown as Record<string, unknown>,
      currentValues: { target_ref: application.ref || null, target_title: application.label },
    };
  }

  private async options(context: AiExecutionContextWithManager): Promise<ApplicationSoftwareOpts> {
    return {
      manager: context.manager,
      tenantId: context.tenantId,
      userId: context.userId ?? null,
      accessScope: await resolveAiParticipationAccessScope(context, 'applications'),
    };
  }

  /** The software of this name, among what the screen offers. Two of them, or none: the person decides. */
  private async choose(
    applicationId: string,
    name: string,
    { publisher, as_typed }: Pick<SetApplicationSoftwareInput, 'publisher' | 'as_typed'>,
    read: ApplicationSoftware,
    options: ApplicationSoftwareOpts,
  ): Promise<Pick<ApplicationSoftwareChoice, 'target' | 'name' | 'editor'>> {
    const { items } = await this.software.choices(applicationId, name, options);
    const suggestion = read.suggestion;
    const offered = suggestion && !items.some((item) => same(item.name, suggestion.name)) ? [suggestion, ...items] : items;
    const said = (item: { name: string; editor: string | null }) => (item.editor ? `${item.name} (${item.editor})` : item.name);
    const named = offered.filter((item) => same(item.name, name));
    const found = publisher ? named.filter((item) => item.editor && same(item.editor, publisher)) : named;
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new BadRequestException(`Several software are named "${name}": ${found.map(said).join(', ')}. Ask the person which one, then pass publisher.`);
    if (as_typed) return { target: { kind: 'new', name, ...(publisher ? { editor: publisher } : {}) }, name, editor: publisher ?? null };
    throw new NotFoundException(
      `No published software is named exactly "${name}"${publisher ? ` by "${publisher}"` : ''}.`
      + (offered.length ? ` Close ones: ${offered.slice(0, 8).map(said).join(', ')}.` : '')
      + ' Pass one of their exact names, or as_typed true to track it under this name when the person agrees.',
    );
  }

  /** The versions asked for, on the deployment servers of the application, against those it has. */
  private async versions(applicationId: string, asked: NonNullable<SetApplicationSoftwareInput['versions']>, current: readonly Version[], options: ApplicationSoftwareOpts): Promise<VersionChange[]> {
    const servers = await this.links.deploymentServersOfApplication(applicationId, { manager: options.manager, tenantId: options.tenantId, kind: 'application' });
    const changes: VersionChange[] = [];
    for (const { server: wanted, version } of asked) {
      const found = wanted ? servers.filter((row) => same(row.name, wanted) || (row.asset_reference && same(row.asset_reference, wanted))) : [];
      if (wanted && found.length !== 1) {
        throw new BadRequestException(found.length
          ? `Several deployment servers are named "${wanted}". Use the AST reference.`
          : `"${wanted}" is not a deployment server of this application.${servers.length ? ` Its servers: ${servers.map((row) => row.name).join(', ')}.` : ' It has none: leave server out.'}`);
      }
      const asset_id = found[0]?.asset_id ?? null;
      if (changes.some((entry) => entry.asset_id === asset_id)) throw new BadRequestException(`One version per server: ${found[0]?.name ?? 'the application itself'} is named twice.`);
      const there = current.filter((row) => row.asset_id === asset_id).map((row) => row.version);
      if (version === null && there.length === 0) throw new BadRequestException(`No version is recorded on ${found[0]?.name ?? 'the application itself'}.`);
      if (there.length === 1 && version !== null && same(there[0], version)) continue;
      changes.push({ asset_id, server: found[0]?.name ?? null, from: there.length ? there.join(', ') : null, to: version });
    }
    return changes;
  }

  /** What brings one list of versions to another, server by server. */
  private differences(from: readonly Version[], to: readonly Version[]): VersionChange[] {
    const at = (list: readonly Version[], asset: string | null) => list.filter((row) => row.asset_id === asset).map((row) => row.version).join(', ') || null;
    return Array.from(new Map([...from, ...to].map((row) => [row.asset_id, row.server])), ([asset_id, server]) => ({ asset_id, server, from: at(from, asset_id), to: at(to, asset_id) }))
      .filter((entry) => entry.from !== entry.to);
  }

  /** One version per server: the first line there takes the new number, the others go. */
  private async writeVersions(applicationId: string, changes: readonly VersionChange[], options: ApplicationSoftwareOpts): Promise<void> {
    for (const { asset_id, to } of changes) {
      const [first, ...others] = (await this.software.get(applicationId, options)).versions.filter((row) => (row.asset?.id ?? null) === asset_id);
      for (const { link_id } of others) await this.software.removeVersion(applicationId, link_id, options);
      if (to === null) {
        if (first) await this.software.removeVersion(applicationId, first.link_id, options);
      } else if (first) await this.software.updateVersion(applicationId, first.link_id, { version: to }, options);
      else await this.software.addVersion(applicationId, { ...(asset_id ? { asset_id } : {}), version: to }, options);
    }
  }
}
