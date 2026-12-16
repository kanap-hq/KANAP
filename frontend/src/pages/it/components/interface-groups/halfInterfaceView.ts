/**
 * The interface list's view by half-interface and its half-interface filter, in the page address: `group` holds the
 * view (absent: one row per interface), `shared_leg_id` the filter of the list (a half-interface's id, or `none`).
 */
export const GROUP_PARAM = 'group';
export const GROUP_BY_HALF_INTERFACE = 'half-interface';
export const SHARED_LEG_PARAM = 'shared_leg_id';
export const WITHOUT_HALF_INTERFACE = 'none';

/** The search and column filters an address holds, as the list sends them (`filters` inline, else its saved `ctx`). */
export function listQueryOf(params: URLSearchParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const name of ['q', 'filters', 'ctx']) {
    const value = params.get(name)?.trim();
    if (value) query[name] = value;
  }
  return query;
}

/** The parameter a 400 of an interface read names (`params.field`), if any. */
export function refusedField(error: unknown): string | undefined {
  return (error as { response?: { data?: { params?: { field?: string } } } } | null)?.response?.data?.params?.field;
}

/** Copies the view and the half-interface filter of `source` into `target`, so the way back to the list keeps them. */
export function carryHalfInterfaceView(target: URLSearchParams, source: URLSearchParams): URLSearchParams {
  for (const name of [GROUP_PARAM, SHARED_LEG_PARAM]) {
    const value = source.get(name);
    if (value) target.set(name, value);
  }
  return target;
}

/** The shape of `GET /interfaces/half-interfaces`. */
export type HalfInterfaceGroup = {
  id: string;
  name: string;
  leg_type: string;
  business_application: { id: string; reference: string | null; name: string } | null;
  middleware_application: { id: string; reference: string | null; name: string } | null;
  interface_count: number;
};
export type HalfInterfaceGroups = {
  items: HalfInterfaceGroup[];
  total: number;
  without_half_interface_count: number;
  interface_count: number;
  limit: number;
  offset: number;
};
