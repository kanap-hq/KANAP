import type { EntityManager } from 'typeorm';

type Band = { min: number; max: number | null };

function effortBand(label: string): Band | null {
  const open = label?.match(/^>(\d+)/);
  if (open) return { min: Number(open[1]), max: null };
  const range = label?.match(/^(\d+)-(\d+)/);
  return range ? { min: Number(range[1]), max: Number(range[2]) } : null;
}

/** The midpoint of a time band, or its lower bound plus half for an open band. */
function estimate(band: Band): number {
  return band.max == null ? band.min * 1.5 : (band.min + band.max) / 2;
}

export function parseEffortFromLabel(label: string): number | null {
  const band = effortBand(label);
  return band && estimate(band);
}

/** One read for both sides. A chosen band that disappeared or cannot be read differs from an empty answer. */
export async function requestEffort(manager: EntityManager, tenantId: string, values: Record<string, string>) {
  const rows: Array<{ system_key: string; label: string | null }> = await manager.query(
    `SELECT c.system_key, v.label
     FROM portfolio_criteria c
     LEFT JOIN portfolio_criterion_values v ON v.tenant_id = c.tenant_id AND v.criterion_id = c.id
       AND v.id::text = ($2::jsonb ->> c.id::text)
     WHERE c.tenant_id = $1 AND c.system_key IN ('time_estimation_it', 'time_estimation_business')
       AND COALESCE($2::jsonb ->> c.id::text, '') <> ''`,
    [tenantId, JSON.stringify(values)],
  );
  const bands: Partial<Record<'it' | 'business', Band>> = {};
  const unreadable: ('it' | 'business')[] = [];
  const effort = (side: 'it' | 'business') => {
    const row = rows.find((r) => r.system_key === 'time_estimation_' + side);
    if (!row) return null;
    const band = effortBand(row.label ?? '');
    if (!band || !Number.isFinite(estimate(band))) {
      unreadable.push(side);
      return null;
    }
    bands[side] = band;
    return estimate(band);
  };
  return { effortIt: effort('it'), effortBusiness: effort('business'), unreadable, bands };
}

/** Conversion and simulation both follow a direct project or the first project linked to a prerequisite request. */
export async function requestProjectDependencies(manager: EntityManager, tenantId: string, requestId: string):
Promise<Array<{ project_id: string; dependency_type: string; notes: string | null }>> {
  return manager.query(
    `SELECT DISTINCT ON (project_id) project_id, dependency_type, notes
     FROM (
       SELECT COALESCE(d.depends_on_project_id, (
         SELECT rp.project_id FROM portfolio_request_projects rp
         WHERE rp.tenant_id = d.tenant_id AND rp.request_id = d.depends_on_request_id
         ORDER BY rp.created_at, rp.id LIMIT 1
       )) AS project_id, d.dependency_type, d.notes, d.created_at, d.id
       FROM portfolio_request_dependencies d WHERE d.tenant_id = $1 AND d.request_id = $2
     ) links
     WHERE project_id IS NOT NULL
     ORDER BY project_id, created_at, id`,
    [tenantId, requestId],
  );
}
