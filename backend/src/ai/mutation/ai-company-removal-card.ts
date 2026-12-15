import { BadRequestException, type HttpException } from '@nestjs/common';
import {
  INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE,
  INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE,
  type CompanyRemoval,
  type CompanyRemovalEffects,
  type CompanyRemovalItem,
} from '../../applications/application-company-removal';
import { businessContributorScope, moduleRightRequired } from '../../auth/module-right-required';
import { Features } from '../../config/features';
import type { DeploymentOption } from '../../interface-bindings/binding-rule';
import type { EntityManager } from 'typeorm';
import { readInterfaceInstanceTitles } from './ai-interface-instance-titles';
import type { AiMutationPreviewChangeDto } from '../ai.types';
import { ENVIRONMENT_LABELS } from '../ai-code-names';
import { aiDeploymentCardLabel } from '../ai-deployment-read';
import { unnamedInstanceText, type AiWriteLanguage } from '../ai-write-texts';

/** The line of the deployments deleted with their last company removed. */
export const DEPLOYMENTS_DELETED_LABEL = 'Deployments deleted, their only company removed, with their bindings and server assignments';
/** The line of the deployments whose deletion was asked directly (`deployments_deleted_direct`). */
export const DEPLOYMENTS_DELETED_DIRECT_LABEL = 'Deployments deleted, with their bindings and server assignments';

/** A step a thread leaves without a binding, in an interface it keeps. */
export type UnboundStep = CompanyRemovalEffects['unbound_steps'][number] & { interface_instance_unnamed?: number };

/** An interface instance item as a card stores it: its rank among the unnamed of its environment, when it needs one. */
type Titled = { unnamed?: number };

/** The names a line of the interface target model shows before it counts the rest (`+3`). */
export const REMOVAL_LINE_NAMED = 10;

/** "1 server assignment", "2 bindings": a count of `contents` in English, for the model. */
export function contentsCountText(kind: string, total: number): string {
  const plural = kind.replace(/_/g, ' ');
  const singular = plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
  return `${total} ${total === 1 ? singular : singular === plural ? `${plural}s` : plural}`;
}

/**
 * The card lines of the thread of an application's companies removed (`application-company-removal.ts`):
 * the interfaces that lose them, and those deleted with what goes with them; the deployments that lose
 * them or are deleted, and the bindings deleted (English labels until the card words them; a
 * deployment by its label, in `language`). Shared by the relation card (`companies`), the card that
 * clears the whole group (`all_companies`), and the cards of a deployment's companies and of an
 * interface's restriction, and the card deleting a deployment. With the interface target model, also
 * the interface instances that lose the company and the legs left without a binding (`unboundSteps`).
 */
export function companyRemovalCardChanges(
  items: CompanyRemovalItem[],
  language: AiWriteLanguage = 'en',
  /** A deployment's deletion asked directly: its line does not say its only company was removed. */
  directDeletion = false,
  /** The thread's steps left without a binding (`effects.unbound_steps`), as the card stored them. */
  unboundSteps: UnboundStep[] = [],
): Record<string, AiMutationPreviewChangeDto> {
  const thread = items.filter((item) => item.type === 'interface');
  const changes: Record<string, AiMutationPreviewChangeDto> = {};
  const named = (item: { reference: string | null; name: string }) => [item.reference, item.name].filter(Boolean).join(' - ');
  // What a deletion takes with it (`contents`, the counts above zero): the card words it, `from` keeps an English text of it.
  const contentsOf = (item: CompanyRemovalItem) => Object.fromEntries(Object.entries(item.contents ?? {})
    .filter(([, total]) => Number(total) > 0).map(([kind, total]) => [kind, Number(total)]));
  const line = (key: string, label: string, entries: Array<{ name: string; contents?: Record<string, number> }>, capped = false) => {
    if (entries.length === 0) return;
    // A long list of the interface target model's lines: the first names, then the rest counted (`+3`).
    const shown = capped && entries.length > REMOVAL_LINE_NAMED
      ? [...entries.slice(0, REMOVAL_LINE_NAMED), { name: `+${entries.length - REMOVAL_LINE_NAMED}` }]
      : entries;
    const items = shown.map(({ name, contents }) => ({ name, role: null, ...(contents && Object.keys(contents).length > 0 ? { contents } : {}) }));
    const english = items.map((item) => {
      const words = Object.entries(item.contents ?? {}).map(([kind, total]) => contentsCountText(kind, Number(total)));
      return words.length > 0 ? `${item.name} (${words.join(', ')})` : item.name;
    });
    changes[key] = { label, from: english.join(', '), to: null, format: 'text', relation_items: { from: items, to: [] } };
  };
  const companiesOf = (item: CompanyRemovalItem) => item.companies.map((company) => company.name).join(', ');
  const environmentName = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
  // A deployment by its label, its companies whole; an older item without its pieces by its English name.
  const optionName = (deployment: DeploymentOption) => aiDeploymentCardLabel(
    { ...deployment, companies: deployment.companies.map((company) => company.name) }, environmentName(deployment.environment), language);
  const deploymentName = (item: CompanyRemovalItem, fallback: string) => (item.deployment ? optionName(item.deployment) : fallback);
  // An interface instance by its environment and name; one without a name among several of its environment, "No name n"
  // as its tab and the delete card title it (`unnamed`, set when the card was stored).
  const instanceName = (environment: string, name: string | null | undefined, unnamed: number | undefined) => [environmentName(environment),
    name || (unnamed === undefined ? null : unnamedInstanceText(language, unnamed))].filter(Boolean).join(' · ');
  line('deployments_restricted', 'Deployments that lose the company',
    items.filter((item) => item.type === 'deployment' && item.action === 'remove_companies').map((item) => ({ name: `${deploymentName(item, item.name)} (${companiesOf(item)})` })));
  // A deployment deleted with what it carries: its server assignments, its bindings and their links to flows, counted.
  line(directDeletion ? 'deployments_deleted_direct' : 'deployments_deleted', directDeletion ? DEPLOYMENTS_DELETED_DIRECT_LABEL : DEPLOYMENTS_DELETED_LABEL,
    items.filter((item) => item.type === 'deployment' && item.action === 'delete').map((item) => ({ name: deploymentName(item, item.name), contents: contentsOf(item) })));
  line('bindings_deleted', 'Interface bindings deleted: their deployment would serve none of the interface\'s companies',
    items.filter((item) => item.type === 'binding').map((item) => ({ name: `${named(item)} (${deploymentName(item, environmentName(item.binding?.environment ?? ''))})` })));
  const restricted = thread.filter((item) => item.action === 'remove_companies');
  if (restricted.length > 0) {
    const items = restricted.map((item) => ({ name: `${named(item)} (${item.companies.map((company) => company.name).join(', ')})`, role: null }));
    changes.interfaces_restricted = {
      label: 'Interfaces that lose the company',
      from: items.map((item) => item.name).join(', '),
      to: null,
      format: 'text',
      relation_items: { from: items, to: [] },
    };
  }
  const deleted = thread.filter((item) => item.action === 'delete');
  if (deleted.length > 0) {
    // The card words what goes with each interface (`contents`, the counts above zero); `from` keeps an English text of it.
    const items = deleted.map((item) => {
      const contents = contentsOf(item);
      return { name: named(item), role: null, ...(Object.keys(contents).length > 0 ? { contents } : {}) };
    });
    const english = items.map((item) => {
      const words = Object.entries(item.contents ?? {}).map(([kind, total]) => contentsCountText(kind, Number(total)));
      return words.length > 0 ? `${item.name} (${words.join(', ')})` : item.name;
    });
    changes.interfaces_deleted = {
      label: 'Interfaces deleted, their only company removed',
      from: english.join(', '),
      to: null,
      format: 'text',
      relation_items: { from: items, to: [] },
    };
  }
  // The interface target model: the instances that lose the company, and the legs the thread leaves without a binding
  // in an interface it keeps (one entry per interface, environment and instance, its legs counted).
  if (Features.INTERFACE_TARGET_MODEL) {
    line('interface_instances_restricted', 'Interface instances that lose the company',
      items.filter((item) => item.type === 'interface_instance' && item.action === 'remove_companies' && item.interface_instance).map((item) => {
        const instance = item.interface_instance!;
        return { name: `${named(item)}, ${instanceName(instance.environment, instance.name, (instance as Titled).unnamed)} (${companiesOf(item)})` };
      }), true);
    const groups = new Map<string, { name: string; legs: Set<number> }>();
    for (const step of unboundSteps) {
      const key = `${step.interface_id}|${step.environment}|${step.interface_instance_id ?? ''}`;
      const group = groups.get(key) ?? {
        name: `${named(step)}, ${instanceName(step.environment, step.interface_instance_name, step.interface_instance_unnamed)}`,
        legs: new Set<number>(),
      };
      group.legs.add(step.order_index);
      groups.set(key, group);
    }
    line('unbound_steps', 'Interfaces kept with legs left without a binding',
      [...groups.values()].map((group) => ({ name: group.name, contents: { legs: group.legs.size } })), true);
  }
  return changes;
}

/**
 * A thread as a card stores it (`thread_removal`, `audience_effects.removal`, `audience_cleared.removal`):
 * its fingerprint and items; with the interface target model, its steps left without a binding too.
 */
export async function storedCompanyRemoval(
  mg: EntityManager, tenantId: string, removal: CompanyRemoval,
): Promise<{ fingerprint: string; items: CompanyRemovalItem[]; unbound_steps?: UnboundStep[] } | null> {
  if (!removal.fingerprint) return null;
  if (!Features.INTERFACE_TARGET_MODEL) return { fingerprint: removal.fingerprint, items: removal.items };
  // The rank of an instance without a name among several of its environment, read once for the interfaces named.
  const instances = removal.items.filter((item) => item.type === 'interface_instance' && item.interface_instance);
  const steps = removal.effects.unbound_steps;
  const titles = await readInterfaceInstanceTitles(mg, tenantId,
    [...instances.map((item) => item.interface_instance!.interface_id), ...steps.filter((step) => step.interface_instance_id).map((step) => step.interface_id)]);
  const rank = (id: string | null) => (id ? titles.get(id)?.unnamed : undefined);
  const items = removal.items.map((item) => (item.type === 'interface_instance' && item.interface_instance && rank(item.id) !== undefined
    ? { ...item, interface_instance: { ...item.interface_instance, unnamed: rank(item.id) } }
    : item));
  // A step's instance by its name even when alone in its environment, as its tab shows it.
  const titled: UnboundStep[] = steps.map((step) => {
    const title = step.interface_instance_id ? titles.get(step.interface_instance_id) : undefined;
    if (!title) return step;
    return { ...step, interface_instance_name: title.name, ...(title.unnamed === undefined ? {} : { interface_instance_unnamed: title.unnamed }) };
  });
  return { fingerprint: removal.fingerprint, items, ...(titled.length ? { unbound_steps: titled } : {}) };
}

/**
 * The instances a stored thread names, by their titles (name, rank among the unnamed): compared at the
 * approval with the thread read again, as the fingerprint does not hold names. Empty with the model off.
 */
export function removalTitlesKey(removal: { items?: CompanyRemovalItem[]; unbound_steps?: UnboundStep[] } | null | undefined): string {
  if (!Features.INTERFACE_TARGET_MODEL || !removal) return '';
  const instances = (removal.items ?? []).filter((item) => item.type === 'interface_instance' && item.interface_instance)
    .map((item) => `${item.id}|${item.interface_instance!.name ?? ''}|${(item.interface_instance as Titled).unnamed ?? ''}`);
  const steps = (removal.unbound_steps ?? []).filter((step) => step.interface_instance_id)
    .map((step) => `${step.interface_instance_id}|${step.interface_instance_name ?? ''}|${step.interface_instance_unnamed ?? ''}`);
  return [...new Set([...instances, ...steps])].sort().join(',');
}

/** The `unbound_steps` a card stored, read defensively (none in a card made before, or with the model off). */
export function storedUnboundSteps(value: unknown): UnboundStep[] {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>).unbound_steps : null;
  return Array.isArray(raw) ? raw as UnboundStep[] : [];
}

/**
 * The refusal of a card whose thread has a blocker, at its preview: a right the person lacks (deleting
 * an interface: the administrator level on applications; deleting a deployment with its servers: the
 * member level on infrastructure; changing the companies of an interface instance: no limited Business
 * Contributor), a deployment that would be left as another of its environment, or an interface instance
 * that would be left with none of its interface's companies.
 * `gesture` opens the sentence ("Removing "Armor SA"", "Clearing the whole group").
 */
export function companyRemovalRefusal(removal: CompanyRemoval, gesture: string): HttpException {
  const named = (ids: string[]) => removal.items.filter((item) => ids.includes(item.id)).map((item) => item.reference || item.name).join(', ');
  const blocker = removal.blockers.find((entry) => entry.resource) ?? removal.blockers[0];
  if (blocker?.code === 'INTERFACE_DELETE_ADMIN_REQUIRED') {
    return moduleRightRequired('applications', 'admin',
      `${gesture} deletes the interfaces ${named(blocker.item_ids)}, whose restriction names no other company: `
      + 'deleting an interface needs the administrator level on applications, which this person does not have. Nothing was proposed.');
  }
  if (blocker?.code === 'DEPLOYMENT_SERVERS_MEMBER_REQUIRED') {
    return moduleRightRequired('infrastructure', 'member',
      `${gesture} deletes the deployments ${named(blocker.item_ids)} with their servers: `
      + 'that needs the member level on infrastructure, which this person does not have. Nothing was proposed.');
  }
  // No level suffices: the person is a Business Contributor limited to their own records.
  if (blocker?.code === 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE') {
    return businessContributorScope('applications',
      `${INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE} Interfaces: ${named(blocker.item_ids)}. Nothing was proposed.`);
  }
  if (blocker?.code === 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED') {
    return new BadRequestException(`${INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE} Interfaces: ${named(blocker.item_ids)}. Nothing was proposed.`);
  }
  return new BadRequestException(
    `${gesture} would leave the deployments ${named(blocker?.item_ids ?? [])} with the same companies and name as another deployment of their environment. `
    + 'Rename or delete one of them first. Nothing was proposed.');
}
