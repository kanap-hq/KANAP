import type { JobRunner, NamedJob } from '../../interface-bindings/interface-treatments';

/** The characters a name keeps where nothing else bounds it (a name, a job, an application, a connection). */
export const AI_TEXT_CUT = 200;
/** The characters a free text keeps in a row of a list: the notes of a job, a text of a mapping rule. */
const AI_NOTES_CUT = 500;

/** A text cut to `max` characters, and whether it was. */
export function cutText(value: string | null, max = AI_TEXT_CUT): { text: string | null; cut: boolean } {
  if (value == null || value.length <= max) return { text: value, cut: false };
  return { text: `${value.slice(0, max - 1)}…`, cut: true };
}

/** The filled texts of a row, each within `max`, with the names of the shortened ones in `texts_cut`. An empty text is absent. */
export function filledTexts(texts: Record<string, string | null | undefined>, max = AI_NOTES_CUT): Record<string, string> {
  const row: Record<string, string> = {};
  const shortened: string[] = [];
  for (const [key, value] of Object.entries(texts)) {
    if (!value?.trim()) continue;
    const { text, cut } = cutText(value, max);
    row[key] = text!;
    if (cut) shortened.push(key);
  }
  return shortened.length ? { ...row, texts_cut: shortened.join(', ') } : row;
}

/**
 * The addresses of a job, which no read of the assistant or of the MCP server gives: an interface's detail, its history.
 * The last two are those of the entries written while a flow held its own.
 */
export const AI_ADDRESS_FIELDS: ReadonlySet<unknown> = new Set(['source_addresses', 'target_addresses', 'monitoring_url', 'source_endpoint', 'target_endpoint']);

/** What the assistant and the MCP server are told of the jobs, and of the addresses they never get. */
export const AI_JOBS_NOTE = 'interface_jobs lists the jobs of the interface, each once, in its number: a job is a name and a place (runs_on, the deployment or the server that '
  + 'runs it; absent: not said), with roles, trigger_type, trigger_details (its schedule), integration_pattern, data_format, authentication_mode and notes. '
  + 'A field that is absent is empty on the screen, and texts_cut names the texts shortened here. jobs of a binding names its jobs in order, by these numbers; '
  + 'none: the binding has no job, and its flow gives the trigger, the pattern and the format. messages are the messages linked to the job in this interface; no link is ever assumed. '
  + 'also_used_by names the other interfaces with the same job: a change of the job changes it for them too. '
  + 'The addresses of a job (source addresses, target addresses, monitoring URL) are never given here and may be filled: '
  + 'say they are read on the screen, and never that there is none. ';

/** The other interfaces a job names at most. */
const USED_BY = 10;

/** Where a job runs, in one text; null for a server that is withheld. */
export const jobRunnerText = (runner: JobRunner, environmentName: (code: string) => string): string | null => (runner.kind === 'deployment'
  ? [runner.application_name, environmentName(runner.environment), runner.name].filter(Boolean).join(' · ')
  : 'withheld' in runner ? null : `${runner.name}${runner.asset_reference ? ` (${runner.asset_reference})` : ''}`);

/** A job as its window shows it, without its addresses. `runs_on` is null when the server is withheld. */
export function aiJob(job: NamedJob, interfaceId: string, messages: string[], environmentName: (code: string) => string): Record<string, unknown> {
  const { runner } = job;
  const others = job.used_by.filter((use) => use.id !== interfaceId).map((use) => use.interface_reference ?? use.name);
  const code = (field: 'trigger_type' | 'integration_pattern' | 'data_format' | 'authentication_mode') => (job[field] ? { [field]: job[field] } : {});
  return {
    name: cutText(job.name).text,
    ...(runner && { runs_on: jobRunnerText(runner, environmentName) }),
    ...(job.roles.length && { roles: job.roles.join(', ') }),
    ...code('trigger_type'), ...code('integration_pattern'), ...code('data_format'), ...code('authentication_mode'),
    ...filledTexts({ trigger_details: job.trigger_details, notes: job.notes }),
    ...(messages.length && { messages }),
    ...(others.length && { also_used_by: others.slice(0, USED_BY) }), ...(others.length > USED_BY && { also_used_by_not_shown: others.length - USED_BY }),
  };
}
