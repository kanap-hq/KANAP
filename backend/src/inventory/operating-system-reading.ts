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
  /** What writing it adds to the workspace: its technology, of the catalog or a new one, and its version. */
  creates?: { technology: 'catalog' | 'created' | null; version: string | null };
  /** The numbers it says that contradict each other: a person tells. */
  numbers?: string[];
  /** Named by a text without a digit (`rolling`): what the machine says without it. */
  unworded?: SystemRead;
};
export type RecordedSystem = { /** The technology and its version. */ label: string; technology: string };

/**
 * The operating system of a machine, by the rules of its technology (`OperatingSystemService`). A text
 * without a digit is a version only when the technology has one of that name: `Ubuntu`, "latest" is Ubuntu. The record has its say too (`besideRecord`).
 */
export async function readSystem(systems: Pick<OperatingSystemService, 'preview'>, mg: EntityManager, tenantId: string, os: ObservedHost['os']): Promise<SystemRead | null> {
  const said = operatingSystemOf(os);
  if (!said) return null;
  const plain = systemRead(said, await systems.preview(mg, tenantId, said.label));
  const worded = said.worded ? await systems.preview(mg, tenantId, said.worded) : null;
  return worded?.version && worded.version.how !== 'created' ? { ...systemRead(said, worded), unworded: plain } : plain;
}

function systemRead(said: { label: string; installed_version: string | null; numbers?: string[] }, found: Awaited<ReturnType<OperatingSystemService['preview']>>): SystemRead {
  const number = { installed_version: said.installed_version, ...(said.numbers ? { numbers: said.numbers } : {}) };
  if (!found) return { label: said.label, technology: said.label, versioned: false, known: false, ...number };
  const version = found.version && (found.version.how !== 'created' || /\d/.test(found.version.label)) ? found.version.label : null;
  const technology = found.version ? found.label.slice(0, -(found.version.label.length + 1)) : found.label;
  const known = found.technology === 'tenant';
  const creates = { technology: found.technology === 'tenant' ? null : found.technology, version: found.version?.how === 'created' ? version : null };
  return { label: version ? found.label : technology, technology, versioned: !!version, known, creates, ...number };
}

/** What a machine says beside its record: a text without a digit says no version where the record has a number. */
export function besideRecord(read: SystemRead, recorded: (RecordedSystem & { installed_version?: string | null }) | null): SystemRead {
  const numbered = !!recorded && (!!recorded.installed_version || /\d/.test(recorded.label.slice(recorded.technology.length)));
  return numbered && read.unworded ? read.unworded : read;
}

/** Whether a record says the system a machine says: the same branch, or its technology when the machine gives no version. */
export function sameSystem(systems: Pick<OperatingSystemService, 'sameBranch'>, read: SystemRead, recorded: RecordedSystem): boolean {
  return read.versioned ? systems.sameBranch(read.label, recorded.label) : read.technology.toLowerCase() === recorded.technology.toLowerCase();
}
