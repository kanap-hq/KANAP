/**
 * The instance selection of the interface reads (list, map, a middleware's legs): the four settings of the
 * "Instances" menu, under the server's parameter names, each holding one value. Absent: no condition.
 */
export const INSTANCE_SELECTION_PARAMS = [
  'environment',
  'used_environment',
  'outside_interface_instance_environment',
  'cross_environment',
] as const;

export type InstanceSelectionParam = (typeof INSTANCE_SELECTION_PARAMS)[number];
export type InstanceSelection = Partial<Record<InstanceSelectionParam, string>>;

const FLAGS: readonly InstanceSelectionParam[] = ['outside_interface_instance_environment', 'cross_environment'];

/**
 * The selection a page address holds (`prefix` keeps a tab's own names apart from the page's), in lower case as the
 * server reads it. Any other value is kept, so a value the server refuses comes back as its refusal; "all" and a
 * flag set to false say no condition.
 */
export function readInstanceSelection(params: URLSearchParams, prefix = ''): InstanceSelection {
  const selection: InstanceSelection = {};
  for (const name of INSTANCE_SELECTION_PARAMS) {
    const value = params.get(`${prefix}${name}`)?.trim().toLowerCase();
    if (!value || (name === 'environment' && value === 'all')) continue;
    if (FLAGS.includes(name) && ['false', '0'].includes(value)) continue;
    selection[name] = value;
  }
  return selection;
}

/** The address with `selection` in place of the one it held. */
export function writeInstanceSelection(params: URLSearchParams, selection: InstanceSelection, prefix = ''): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const name of INSTANCE_SELECTION_PARAMS) {
    const value = selection[name];
    if (value) next.set(`${prefix}${name}`, value); else next.delete(`${prefix}${name}`);
  }
  return next;
}

/** The number of settings in use, shown on the button. */
export function instanceSelectionCount(selection: InstanceSelection): number {
  return INSTANCE_SELECTION_PARAMS.filter((name) => !!selection[name]).length;
}

/** 400 `INTERFACE_QUERY_INVALID`: a read refused a parameter (an address written by hand). */
export function isInterfaceQueryRefusal(error: unknown): boolean {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null | undefined)?.response;
  return response?.status === 400 && response.data?.code === 'INTERFACE_QUERY_INVALID';
}

/** The sentence keys (`it:`) of the warnings an interface file export sends; an unknown code says nothing. */
const EXPORT_WARNING_KEYS: Record<string, string> = {
  INTERFACE_FILE_LINKS_WITHHELD: 'components.interfaceSelection.linksWithheld',
};

export function interfaceExportWarningKeys(codes: readonly string[]): string[] {
  return [...new Set(codes.map((code) => EXPORT_WARNING_KEYS[code]).filter((key): key is string => !!key))];
}

/** With the interface model, the two count columns of today sort on the counter they show. */
const TARGET_SORT_FIELDS: Record<string, string> = { environment_coverage: 'environment_count', bindings_count: 'usage_count' };

/** The `sort` of the list and of `/interfaces/ids` for a sort on a column id (`environment_coverage:DESC`). */
export function interfaceTargetSort(sort: string): string {
  const [field, ...rest] = sort.split(':');
  const mapped = TARGET_SORT_FIELDS[field];
  return mapped ? [mapped, ...rest].join(':') : sort;
}
