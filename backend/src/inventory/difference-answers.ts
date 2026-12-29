import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { ServerField } from './server-fields';

/**
 * What the inventory and a record say differently is a question, with two answers: the record takes what the
 * inventory says (`take`, written by the next application), or it keeps what it has (`keep`). The answer is
 * kept on the machine (`asset_external_links.proposal.answers`) by the key of the difference (`Difference.key`),
 * with what both said that day: the question comes back once the inventory or the record says something else.
 */
export const softwareKey = (hostId: string, id: string): string => `software:${hostId}:${id}`;
export const systemKey = (hostId: string): string => `system:${hostId}`;
export const fieldKey = (field: ServerField, hostId: string): string => `${field}:${hostId}`;
export const linkKey = (linkId: string): string => `link:${linkId}`;
/** A server the inventory lists no more: taking it retires its record. */
export const missingKey = (hostId: string): string => `missing:${hostId}`;
/** Several numbers for one link: the record alone settles it. */
export const numbersKey = (linkId: string): string => `numbers:${linkId}`;
/** The operating system Netbox says otherwise than GLPI, on a record. */
export const netboxSystemKey = (assetId: string): string => `netbox_system:${assetId}`;

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
export const DIFFERENCE_KEY = new RegExp(`^(?:software:${UUID}:${UUID}|(?:system|link|missing|numbers|netbox_system|name|serial_number|address|rack|location):${UUID})$`);
/** As many as one request takes. */
export const ANSWERS_MAX = 500;

export const DIFFERENCE_ANSWERS = ['take', 'keep'] as const;
export type DifferenceAnswer = (typeof DIFFERENCE_ANSWERS)[number];
/**
 * A deployment to create. With `company_ids`, a precise one: its name, and the companies it serves (none: all those of the
 * application), beside the others of its environment. Without, the one of an environment that has none.
 */
export type NewDeployment = { environment: string; name?: string | null; company_ids?: string[] };
/** Where an application runs on a server, as a person says it: one of its deployments, or a new one. */
export type DeploymentChoice = { id: string } | NewDeployment;
/** `value`: what the inventory and the record said (`valueOf`). `deployment`: the one taken, for an application the server has none of. */
export type KeptAnswer = { answer: DifferenceAnswer; value: string; deployment?: DeploymentChoice };

/** What tells the deployments of an application apart: their environment, their name and their companies. */
export const deploymentIdentity = ({ environment, name, company_ids }: NewDeployment): string => JSON.stringify([environment, (name ?? '').trim().toLowerCase(), [...(company_ids ?? [])].sort()]);

/**
 * What a choice is with the deployments in service today (`companies`: those of the application): one of them, or the one
 * to create, which is the one somebody created since. Null when it no longer answers: gone, several where there was none,
 * or for a company that left the application.
 */
export function deploymentToday(choice: DeploymentChoice, { in_service, companies }: { in_service: ReadonlyArray<{ id: string; environment: string; name: string | null; companies: ReadonlyArray<{ id: string }> }>; companies: ReadonlyArray<{ id: string }> }): DeploymentChoice | null {
  if ('id' in choice) return in_service.some(({ id }) => id === choice.id) ? { id: choice.id } : null;
  const { environment, name = null, company_ids } = choice;
  const there = in_service.filter((one) => one.environment === environment);
  if (!company_ids) return there.length === 0 ? { environment } : there.length === 1 ? { id: there[0].id } : null;
  const same = there.find((one) => deploymentIdentity({ environment, name: one.name, company_ids: one.companies.map(({ id }) => id) }) === deploymentIdentity(choice));
  if (same) return { id: same.id };
  return company_ids.every((id) => companies.some((company) => company.id === id)) ? { environment, name, company_ids } : null;
}

/** What the inventory and the record say in the rows of one key, as an answer keeps it. */
export const valueOf = (rows: ReadonlyArray<{ kind: string; read: { version: string | null } | null; recorded: { version: string | null; installed_version: string | null } | null; since: string | null }>): string =>
  createHash('sha256').update(rows.map(({ kind, read, recorded, since }) => JSON.stringify([kind, read?.version ?? null, recorded?.version ?? null, recorded?.installed_version ?? null, since])).sort().join()).digest('hex').slice(0, 16);

type Answered = { id: string; asset_id: string | null; proposal: { asset_id?: string; answers?: Record<string, KeptAnswer> } };
/**
 * A machine proposed anew keeps the answers it holds: a reading, or a decision, before the button takes none back.
 * Those about the machine itself go when its record is another one.
 */
export function withAnswers<P extends { asset_id?: string; answers?: Record<string, KeptAnswer> }>(before: Answered | undefined, proposal: P, assetId: string | null = null): P {
  const { answers: _, ...rest } = proposal;
  const same = (before?.asset_id ?? before?.proposal.asset_id ?? null) === (assetId ?? proposal.asset_id ?? null);
  const kept = Object.entries(before?.proposal.answers ?? {}).filter(([key]) => same || !key.includes(before!.id));
  return (kept.length > 0 ? { ...rest, answers: Object.fromEntries(kept) } : rest) as P;
}

/** Every answer kept in the workspace, by its key. */
export async function keptAnswers(mg: Pick<EntityManager, 'query'>, tenantId: string): Promise<Map<string, KeptAnswer>> {
  const rows: Array<{ key: string; value: KeptAnswer }> = await mg.query(
    `SELECT e.key, e.value FROM asset_external_links h CROSS JOIN LATERAL jsonb_each(h.proposal->'answers') AS e(key, value) WHERE h.tenant_id = $1 AND jsonb_typeof(h.proposal->'answers') = 'object'`, [tenantId],
  );
  return new Map(rows.map(({ key, value }) => [key, value]));
}

/** Forgets these answers: they were written, refused, or taken back. */
export async function forgetAnswers(mg: Pick<EntityManager, 'query'>, tenantId: string, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  await mg.query(
    `UPDATE asset_external_links h SET proposal = CASE WHEN (h.proposal->'answers') - $2::text[] = '{}'::jsonb THEN h.proposal - 'answers' ELSE jsonb_set(h.proposal, '{answers}', (h.proposal->'answers') - $2::text[]) END, updated_at = now()
      WHERE h.tenant_id = $1 AND jsonb_typeof(h.proposal->'answers') = 'object' AND (h.proposal->'answers') ?| $2::text[]`,
    [tenantId, keys],
  );
}
