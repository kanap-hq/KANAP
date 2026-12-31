import type { EntityManager } from 'typeorm';
import { INVENTORY_LIMITS } from './inventory.types';

/**
 * Where an inventory says a server is (`observed.place`), and the site of the workspace that is. A place is
 * written with the ones it stands in, as GLPI does: `France > Lyon > Room 2`. The site is looked for on the
 * place itself, then above it: what a person answered (GLPI alone, on its configuration:
 * `metadata_json.site_map`, by place), else the one site of that name. Without either, the place is a question.
 */
const WITHIN = ' > ';

/** A site to create with the rest, when a person applies: what a record needs, and nothing more. */
export type NewSite = { name: string; hosting_type: string };
export type SiteAnswer = { location_id: string } | { new_location: NewSite };
/** `from`: an answer given on this place, on one above it, or the name. `at`: the place that says it. */
export type SiteFound = { name: string; answer: SiteAnswer; from: 'place' | 'above' | 'name'; at: string };
/** What a person answered, by place: a site by its id, or one to create. */
export type SiteMap = Record<string, string | NewSite>;

export type Site = { id: string; reference: string | null; name: string };
export type Sites = {
  /** Null: no site for this place, nor for one above it. */
  of: (place: string) => SiteFound | null;
  answers: SiteMap;
  byId: ReadonlyMap<string, Site>;
  named: (name: string) => Site | null;
};

const plain = (text: string): string => text.trim().toLowerCase();
export const placeKey = (place: string): string => place.split(WITHIN).map(plain).join(WITHIN);

/** The place, then the ones it stands in. */
export function placeAndAbove(place: string): string[] {
  const names = place.split(WITHIN);
  return names.map((_, index) => names.slice(0, names.length - index).join(WITHIN));
}
export const isWithin = (place: string, above: string): boolean => placeKey(place).startsWith(`${placeKey(above)}${WITHIN}`);

const CONFIG = `tenant_id = $1 AND provider_kind = 'inventory' AND provider_key = 'glpi'`;

export async function sitesOf(mg: Pick<EntityManager, 'query'>, tenantId: string, source: string): Promise<Sites> {
  const rows: Site[] = await mg.query(`SELECT id, location_reference AS reference, name FROM locations WHERE tenant_id = $1 ORDER BY id`, [tenantId]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byName = new Map<string, Site | null>();
  // Two sites of one name: neither is said to be the one.
  for (const row of rows) byName.set(plain(row.name), byName.has(plain(row.name)) ? null : row);
  const named = (name: string): Site | null => byName.get(plain(name)) ?? null;
  // A file has no settings: its places are answered on its servers.
  const [config]: Array<{ site_map: SiteMap | null }> = source !== 'glpi' ? [] : await mg.query(`SELECT metadata_json->'site_map' AS site_map FROM ai_adapter_configs WHERE ${CONFIG}`, [tenantId]);
  const answers = config?.site_map ?? {};
  const answered = new Map(Object.entries(answers).map(([place, answer]) => [placeKey(place), answer]));
  const answerFor = (place: string): Pick<SiteFound, 'name' | 'answer'> | null => {
    const answer = answered.get(placeKey(place));
    if (!answer) return null;
    // One created since, by hand or by an application, is that site. One deleted since answers nothing.
    const site = typeof answer === 'string' ? byId.get(answer) : named(answer.name);
    if (site) return { name: site.name, answer: { location_id: site.id } };
    return typeof answer === 'string' ? null : { name: answer.name, answer: { new_location: answer } };
  };
  const find = (place: string): SiteFound | null => {
    for (const at of placeAndAbove(place)) {
      const answer = answerFor(at);
      if (answer) return { ...answer, from: at === place ? 'place' : 'above', at };
      const site = named(at.split(WITHIN).at(-1)!);
      if (site) return { name: site.name, answer: { location_id: site.id }, from: 'name', at };
    }
    return null;
  };
  const found = new Map<string, SiteFound | null>();
  return {
    byId, named, answers,
    of: (place) => { if (!found.has(place)) found.set(place, find(place)); return found.get(place)!; },
  };
}

/** The sites an application has just created: the places answered by them hold their number from now on, whatever they are named later. */
export async function placesCreated(mg: Pick<EntityManager, 'query'>, tenantId: string, created: ReadonlyMap<string, string>): Promise<void> {
  if (created.size === 0) return;
  const [config]: Array<{ site_map: SiteMap | null }> = await mg.query(`SELECT metadata_json->'site_map' AS site_map FROM ai_adapter_configs WHERE ${CONFIG} FOR UPDATE`, [tenantId]);
  if (!config?.site_map) return;
  const answers = Object.fromEntries(Object.entries(config.site_map).map(([place, answer]) => [place, typeof answer === 'string' ? answer : created.get(plain(answer.name)) ?? answer]));
  await mg.query(`UPDATE ai_adapter_configs SET metadata_json = jsonb_set(metadata_json, '{site_map}', $2::jsonb), updated_at = now() WHERE ${CONFIG}`, [tenantId, JSON.stringify(answers)]);
}

/** A place as a source writes it, bounded: an inventory in a file may write it without its spaces. */
export function placeText(value: string | null | undefined): string | null {
  const names = String(value ?? '').split(/\s+>\s+/).map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(WITHIN).slice(0, INVENTORY_LIMITS.place).trim() : null;
}
