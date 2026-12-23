import type { EntityManager } from 'typeorm';

export type BindingLifecycle = string;

export function normalizeBindingLifecycle(value: unknown): BindingLifecycle {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'enabled') return 'active';
  if (raw === 'paused') return 'active';
  return raw;
}

// Missing or blank values have no lifecycle.
export function effectiveStatus(status: string | null) {
  return status?.trim() ? normalizeBindingLifecycle(status) : null;
}

/** All usages of one instance, before any selection or grouping by configuration. */
export function computedLifecycle(states: readonly (string | null)[], catalog: ReadonlySet<string>): string | null {
  const codes = new Set(states.map(effectiveStatus));
  if (codes.has('active')) return 'active';
  if (!codes.size || codes.has(null)) return null;
  const priority = ['deprecated', 'proposed', 'retired'];
  if (codes.size === 1) {
    const [code] = codes;
    return code && (priority.includes(code) || catalog.has(code)) ? code : null;
  }
  if ([...codes].some((code) => !code || !priority.includes(code))) return null;
  return priority.find((code) => codes.has(code)) ?? null;
}

// Resolve custom codes in one tenant read only when a usage has one.
export async function instanceLifecycles(mg: EntityManager, tenant: string,
  rows: { interface_instance_id: string; status: string | null }[]) {
  const values = new Map<string, (string | null)[]>();
  let custom = false;
  for (const row of rows) {
    const status = effectiveStatus(row.status);
    if (status && !['active', 'deprecated', 'proposed', 'retired'].includes(status)) custom = true;
    if (!values.has(row.interface_instance_id)) values.set(row.interface_instance_id, []);
    values.get(row.interface_instance_id)!.push(status);
  }
  const catalog = new Set<string>();
  if (custom) {
    const [data] = await mg.query("SELECT metadata->'it_ops'->'lifecycle_states' AS states FROM tenants WHERE id=$1", [tenant]);
    if (Array.isArray(data?.states)) for (const state of data.states) {
      if (typeof state?.code === 'string') catalog.add(state.code.trim().toLowerCase());
    }
  }
  return new Map([...values].map(([id, states]) => [id, computedLifecycle(states, catalog)]));
}
