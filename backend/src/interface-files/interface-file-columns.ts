/**
 * The interface file: one table (a CSV, or a workbook of one sheet) whose `row_type` column says what
 * each row describes. Its columns, with the row types that carry each one, are declared here once for the
 * export and the import. `required`: the row needs the value to create its record; `optional`: the row may
 * carry it. A row never fills a column its type does not carry. Column ids are stable English identifiers;
 * catalog values are written by their code.
 */

export const INTERFACE_FILE_ROW_TYPES = ['interface', 'leg', 'instance', 'job', 'usage', 'link'] as const;
export type InterfaceFileRowType = (typeof INTERFACE_FILE_ROW_TYPES)[number];
export type InterfaceFileColumnUse = 'required' | 'optional';

const R = 'required';
const O = 'optional';
const ALL = Object.fromEntries(INTERFACE_FILE_ROW_TYPES.map((type) => [type, R])) as Record<InterfaceFileRowType, typeof R>;
/** What a usage says itself, and what its jobs say. */
const USAGE = { usage: O } as const;
const JOB = { job: O } as const;

export const INTERFACE_FILE_COLUMNS = {
  row_type: ALL,
  /** `INT-n` of an interface; the id of an instance or of a job; a leg's id only when its interface has two legs of its type. */
  ref: { interface: O, leg: O, instance: O, job: O },
  interface: { leg: R, instance: R, usage: O, link: O },
  business_code: { interface: O },
  name: { interface: R, instance: O, job: R },
  business_purpose: { interface: R },
  /** The code of the interface type catalog. */
  interface_type: { interface: O },
  /** The code of the data category catalog. */
  data_category: { interface: O },
  source_application: { interface: R },
  target_application: { interface: R },
  route_type: { interface: R },
  /** Required on a route through middleware. */
  middleware_applications: { interface: O },
  lifecycle: { interface: O, instance: O },
  leg_type: { leg: R, usage: R, link: R },
  trigger_type: { leg: O, job: O },
  integration_pattern: { leg: O, job: O },
  data_format: { leg: O, job: O },
  job_name: { leg: O },
  instance: { usage: O, link: R },
  /** The attachment of the instance, never the environment of a deployment. */
  environment: { instance: R, usage: O },
  companies: { instance: O },
  source_deployment: { usage: R },
  target_deployment: { usage: R },
  /** The environments of the two deployments, always written. */
  source_environment: USAGE,
  target_environment: USAGE,
  status: USAGE,
  /** The jobs of a usage, in order: the `ref` of their rows. */
  jobs: USAGE,
  /** Where a job runs: a deployment, or a server by its reference (AST-n). */
  runs_on: JOB,
  roles: JOB,
  trigger_details: JOB,
  authentication_mode: JOB,
  monitoring_url: JOB,
  /** One address per line. */
  source_addresses: JOB,
  target_addresses: JOB,
  connection: { link: R },
  notes: { link: O, job: O },
} as const satisfies Record<string, Partial<Record<InterfaceFileRowType, InterfaceFileColumnUse>>>;

export type InterfaceFileColumn = keyof typeof INTERFACE_FILE_COLUMNS;
export const INTERFACE_FILE_HEADERS = Object.keys(INTERFACE_FILE_COLUMNS) as InterfaceFileColumn[];

/** The use of `column` on a row of `type`, or null when that row type does not carry it or the column is unknown. */
export function interfaceFileColumnUse(column: string, type: InterfaceFileRowType): InterfaceFileColumnUse | null {
  if (!Object.hasOwn(INTERFACE_FILE_COLUMNS, column)) return null;
  const uses: Partial<Record<string, InterfaceFileColumnUse>> = INTERFACE_FILE_COLUMNS[column as InterfaceFileColumn];
  return Object.hasOwn(uses, type) ? uses[type]! : null;
}

/** The cells of one row, in the order of the headers. A value in a column its type does not carry is a programming error. */
export function interfaceFileRow(type: InterfaceFileRowType, values: Partial<Record<InterfaceFileColumn, string | null>>): Array<string | null> {
  for (const [column, value] of Object.entries(values)) {
    if (value != null && value !== '' && !interfaceFileColumnUse(column, type)) {
      throw new Error(`A ${type} row has no ${column} column.`);
    }
  }
  return INTERFACE_FILE_HEADERS.map((column) => (column === 'row_type' ? type : values[column] ?? null));
}
