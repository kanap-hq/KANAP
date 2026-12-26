import type { EntityManager } from 'typeorm';
import type { OperatingSystemService } from '../technologies/operating-system.service';
import { operatingSystemOf } from './inventory-plan';
import type { ObservedHost } from './server-recognition';

/** The operating system a machine says, as the records name it. */
export type SystemRead = {
  /** What it is written under. */
  label: string;
  /** The technology it is, or would be; `versioned`: with a version. */
  technology: string;
  versioned: boolean;
  /** The technology is the workspace's already. */
  known: boolean;
  installed_version: string | null;
};
export type RecordedSystem = { /** The technology and its version. */ label: string; technology: string };

/**
 * The operating system of a machine, by the rules of its technology (`OperatingSystemService`). A text
 * without a digit is a version only when the technology has one of that name: `Ubuntu`, "latest" is Ubuntu.
 */
export async function readSystem(systems: Pick<OperatingSystemService, 'preview'>, mg: EntityManager, tenantId: string, os: ObservedHost['os']): Promise<SystemRead | null> {
  const said = operatingSystemOf(os);
  if (!said) return null;
  const worded = said.worded ? await systems.preview(mg, tenantId, said.worded) : null;
  const named = worded?.version && worded.version.how !== 'created' ? worded : null;
  const found = named ?? await systems.preview(mg, tenantId, said.label);
  if (!found) return { label: said.label, technology: said.label, versioned: false, known: false, installed_version: said.installed_version };
  const version = found.version && (found.version.how !== 'created' || /\d/.test(found.version.label)) ? found.version.label : null;
  const technology = found.version ? found.label.slice(0, -(found.version.label.length + 1)) : found.label;
  return { label: version ? found.label : technology, technology, versioned: !!version, known: found.technology === 'tenant', installed_version: said.installed_version };
}

/** Whether a record says the system a machine says: the same branch, or its technology when the machine gives no version. */
export function sameSystem(systems: Pick<OperatingSystemService, 'sameBranch'>, read: SystemRead, recorded: RecordedSystem): boolean {
  return read.versioned ? systems.sameBranch(read.label, recorded.label) : read.technology.toLowerCase() === recorded.technology.toLowerCase();
}
