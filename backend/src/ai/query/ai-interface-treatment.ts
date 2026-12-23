import type { EntityManager } from 'typeorm';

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

/** The addresses of a job, which no read of the assistant or of the MCP server gives: an interface's detail, its half-interfaces, their history. */
export const AI_ADDRESS_FIELDS: ReadonlySet<unknown> = new Set(['source_endpoint', 'target_endpoint', 'monitoring_url']);

/** What the assistant and the MCP server are told of a job's fields, and of the addresses they never get. */
export const AI_JOB_FIELDS_NOTE = 'job_name, result_name, data_format, trigger_details (its schedule), authentication_mode, integration_tool and notes '
  + 'describe its job: a field that is absent is empty on the screen, and texts_cut names the texts shortened here. '
  + 'Its technical addresses (source address, target address, monitoring URL) are never given here and may be filled: '
  + 'say they are read on the screen, and never that there is none. ';

export type JobFields = {
  effective_job_name?: string | null; result_name?: string | null; data_format?: string | null; trigger_details?: string | null;
  authentication_mode?: string | null; env_notes?: string | null; integration_tool_application_name?: string | null;
};

/** The job of a usage or of a shared configuration as its window shows it, without its addresses. */
export function aiJobFields(row: JobFields): Record<string, string> {
  return {
    ...(row.data_format && { data_format: row.data_format }),
    ...(row.authentication_mode && { authentication_mode: row.authentication_mode }),
    ...filledTexts({
      job_name: row.effective_job_name, result_name: row.result_name, trigger_details: row.trigger_details,
      integration_tool: row.integration_tool_application_name, notes: row.env_notes,
    }),
  };
}

export type JobRunner = { job_runner_instance_id?: string | null; job_runner_asset_id?: string | null; job_runner_withheld?: true };

/** Where the jobs run, by the id of the deployment or of the server (those the detail's reader may read). */
export async function runnerNames(
  manager: EntityManager, tenantId: string, rows: JobRunner[], environmentName: (code: string) => string,
): Promise<Map<string, string>> {
  const ids = (field: 'job_runner_instance_id' | 'job_runner_asset_id') => [...new Set(rows.map((row) => row[field]).filter((id): id is string => !!id))];
  const deployments = ids('job_runner_instance_id'), servers = ids('job_runner_asset_id');
  if (!deployments.length && !servers.length) return new Map();
  const found: Array<{ id: string; name: string; environment: string | null; detail: string | null }> = await manager.query(
    `SELECT d.id::text AS id, a.name, d.environment, d.name AS detail FROM app_instances d
       JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])
     UNION ALL SELECT s.id::text, s.name, NULL, s.asset_reference FROM assets s WHERE s.tenant_id = $1 AND s.id = ANY($3::uuid[])`,
    [tenantId, deployments, servers]);
  return new Map(found.map((row) => [row.id, row.environment === null ? `${row.name}${row.detail ? ` (${row.detail})` : ''}`
    : [row.name, environmentName(row.environment), row.detail].filter(Boolean).join(' · ')]));
}

/** `runs_on` of a row: absent when nothing says it, null when the server is withheld. */
export function runsOn(row: JobRunner, names: Map<string, string>): { runs_on?: string | null } {
  if (row.job_runner_withheld) return { runs_on: null };
  const name = names.get(row.job_runner_instance_id ?? row.job_runner_asset_id ?? '');
  return name === undefined ? {} : { runs_on: name };
}
