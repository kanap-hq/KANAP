import type { TFunction } from 'i18next';
import type { CsvReportMessage } from '../../../../components/csv/csvMessage';
import type { InterfaceFileGap, InterfaceFileReport } from '../../../../api/endpoints/interfaceFiles';
import { environmentLabel } from '../../../../utils/applicationEnvironments';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The sentence a refused value takes, by the column it was written in. */
const VALUE_CONTEXTS: Record<string, string> = {
  source_application: 'application', target_application: 'application', business_application: 'application',
  middleware_application: 'application', middleware_applications: 'application', integration_tool: 'application',
  companies: 'company', source_deployment: 'deployment', target_deployment: 'deployment', connection: 'connection',
  environment: 'environment', source_environment: 'environment', target_environment: 'environment',
};
/** The sentence of a value that names several records, by its column. */
const AMBIGUOUS_CONTEXTS: Record<string, string> = { leg_type: 'leg', instance: 'instance', business_code: 'code' };
/** The sentence of a value that disagrees with the record the row names, by its column. */
const REF_MISMATCH_CONTEXTS: Record<string, string> = { ref: 'leg', interface: 'instanceInterface', environment: 'instanceEnvironment' };
/** The sentences without the value, for a value the screen does not show (an id) or the server did not give. */
const WITHOUT_VALUE = new Set(['INTERFACE_FILE_VALUE_INVALID', 'INTERFACE_FILE_NOT_FOUND', 'INTERFACE_FILE_AMBIGUOUS', 'INTERFACE_FILE_REF_REFUSED']);

/**
 * A row of the report as the screen words it: an environment by its label, no id, the sentence of its
 * column, a refusal of the interfaces' rules in the words of a file row, and the generic sentence for a
 * code without one, never the server's English.
 */
function readableMessage(item: CsvReportMessage, t: TFunction): CsvReportMessage {
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(item.params ?? {})) if (!(typeof value === 'string' && UUID.test(value))) params[name] = value;
  const env = (value: string | number | undefined) => environmentLabel((key) => t(`it:${key}`), value === undefined ? null : String(value));
  if (params.environment !== undefined) params.environment = env(params.environment);
  let code = item.code ?? '';
  const column = item.column ?? '';
  // A refused command puts its column on the row only: the sentence names it all the same.
  if (column && params.column === undefined) params.column = column;
  if (code === 'INTERFACE_FILE_VALUE_INVALID') params.context = VALUE_CONTEXTS[column] ?? '';
  if (code === 'INTERFACE_FILE_AMBIGUOUS') {
    params.context = AMBIGUOUS_CONTEXTS[column] ?? (params.candidates === undefined ? 'bare' : '');
    if (column === 'instance') params.value = env(params.value);
  }
  // A leg named by an id of another interface or type, an instance named on a row that gives another interface or
  // environment: their own sentences (the other columns are values of a stored record that the file cannot change).
  if (code === 'INTERFACE_FILE_REF_MISMATCH') params.context = REF_MISMATCH_CONTEXTS[column] ?? '';
  if (WITHOUT_VALUE.has(code) && params.value === undefined && params.context !== 'leg') params.context = 'bare';
  // A sentence, or its plural forms only.
  const has = (key: string) => !!t(`errors:${key}`, { defaultValue: '' }) || !!t(`errors:${key}_other`, { defaultValue: '' });
  if (code && !code.startsWith('INTERFACE_FILE_') && has(`interfaceFileRows.${code}`)) code = `interfaceFileRows.${code}`;
  const known = !!code && has(code);
  return { ...item, code: known ? code : 'INTERFACE_FILE_ROW_REFUSED', params, message: t('errors:INTERFACE_FILE_ROW_REFUSED') };
}

/** The report with each row, warning and note in the screen's words. */
export function readableReport(report: InterfaceFileReport, t: TFunction): InterfaceFileReport {
  return { ...report, errors: report.errors.map((item) => readableMessage(item, t)), warnings: report.warnings.map((item) => readableMessage(item, t)) };
}

/** The sentence of a gap to confirm, with its reach. */
export function gapSentence(gap: InterfaceFileGap, t: TFunction): string {
  const env = (value: string | null) => environmentLabel((key) => t(`it:${key}`), value);
  if (gap.code === 'INTERFACE_FILE_SHARED_CHANGE') {
    const scope = gap.scope ?? { interface_count: 0, interface_instance_count: 0, environment_count: 0 };
    return t('errors:INTERFACE_FILE_SHARED_CHANGE', {
      context: gap.operation.includes('shared_leg') ? 'halfInterface' : '',
      interfaces: t('errors:interfaceFileScope.interfaces', { count: scope.interface_count }),
      instances: t('errors:interfaceFileScope.instances', { count: scope.interface_instance_count }),
      environments: t('errors:interfaceFileScope.environments', { count: scope.environment_count }),
    });
  }
  // Each pair once; an end without an environment leaves the other alone.
  const environments = [...new Set((gap.environments ?? []).map(({ source_environment: source, target_environment: target }) => (source && target
    ? t('it:components.interfaceFileImport.pair', { source: env(source), target: env(target) })
    : env(source ?? target))).filter(Boolean))];
  const sentence = t('errors:INTERFACE_FILE_OUTSIDE_ATTACHMENT', { context: environments.length ? '' : 'bare', environments: environments.join(', ') });
  // The instance by its attachment and name: two instances of one attachment are told apart.
  const instance = gap.instance && [env(gap.instance.environment), gap.instance.name?.trim()].filter(Boolean).join(' · ');
  return instance ? `${sentence} ${t('it:components.interfaceFileImport.instance', { instance })}` : sentence;
}
