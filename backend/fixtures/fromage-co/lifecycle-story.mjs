// What the runner (setup-tenant.mjs) says of the life of the Fromage & Co systems: the projects that
// deal with the ends of support, and the software found on three servers. Project names are the
// English ones of the CSV files, translated by the runner; software names are not translated.

/**
 * The ends of support a project deals with. `item`: the technology and its version line, the
 * application, or the server whose hardware ends. `servers`: those the project takes over, linked to
 * it so the report counts them as covered.
 */
export const DEADLINE_PROJECTS = [
  { item: 'Legacy HR System', project: 'Workday Global Rollout', servers: [] },
  { item: 'PostgreSQL', version: '13', project: 'PostgreSQL 13 Retirement', servers: ['PAR-DB-01'] },
  { item: 'Microsoft SQL Server', version: '2017', project: 'SQL Server Consolidation', servers: ['PAR-APP-01'] },
  { item: 'PAR-ESX-03', project: 'Virtualization Cluster Renewal', servers: ['PAR-ESX-03'] },
  { item: 'PAR-ESX-04', project: 'Virtualization Cluster Renewal', servers: ['PAR-ESX-04'] },
];

/** The line of a version: 13 for 13.14. */
const lineOf = (version) => String(version ?? '').split('.')[0];

/** Attaches the projects to the ends of support. A project already attached is left as it is. */
export async function ensureDeadlineProjects({ t, apiGet, apiPost, getAll, warn, ok }) {
  const { items: rows } = await apiGet('/technologies/reports/end-of-support?horizon_months=36');
  const projects = await getAll('/portfolio/projects?limit=1000&status=all');
  const assets = await getAll('/assets?limit=1000');
  for (const { item, version, project, servers } of DEADLINE_PROJECTS) {
    const row = rows.find((deadline) => deadline.item_name === item && (version ? lineOf(deadline.version) === version : true));
    const id = projects.find((entry) => entry.name === t(project))?.id;
    if (!row || !id) {
      warn(`End of support of '${item}' not tied to '${project}': one of them is missing`);
      continue;
    }
    if (row.actions?.some((action) => action.type === 'project' && action.id === id)) continue;
    for (const server of servers) {
      await apiPost(`/assets/${assets.find((asset) => asset.name === server)?.id}/relations/projects`, { id });
    }
    await apiPost(`/technologies/reports/end-of-support/${row.key}/actions`, { type: 'project', id });
  }
  ok('Projects tied to the ends of support');
}

/**
 * The software found on three servers: `[publisher, name, version]`. The versions of a few of them
 * have known vulnerabilities; the last three of the backup server are the utilities a technician
 * left there.
 */
export const SERVER_SOFTWARE = {
  'PAR-DB-01': { fqdn: 'par-db-01.fromage-co.local', system: 'Ubuntu 22.04 LTS', software: [
    ['PostgreSQL Global Development Group', 'PostgreSQL', '13.14'],
    ['PgBouncer', 'PgBouncer', '1.22.0'],
    ['OpenBSD', 'OpenSSH', '9.6'],
    ['Datadog, Inc.', 'Datadog Agent', '7.52.0'],
    ['Sophos Limited', 'Sophos Protection for Linux', '2024.1'],
  ] },
  'PAR-WEB-01': { fqdn: 'par-web-01.fromage-co.local', system: 'Ubuntu 22.04 LTS', software: [
    ['F5, Inc.', 'nginx', '1.24.0'],
    ['OpenSSL Software Foundation', 'OpenSSL', '3.0.13'],
    ['OpenBSD', 'OpenSSH', '9.6'],
    ['Electronic Frontier Foundation', 'Certbot', '2.9.0'],
    ['Datadog, Inc.', 'Datadog Agent', '7.52.0'],
    ['Sophos Limited', 'Sophos Protection for Linux', '2024.1'],
  ] },
  'PAR-BKP-01': { fqdn: 'par-bkp-01.fromage-co.local', system: 'Windows Server 2022', software: [
    ['Veeam Software Group GmbH', 'Veeam Backup & Replication', '12.1.2.172'],
    ['Veeam Software Group GmbH', 'Veeam Backup Enterprise Manager', '12.1.2.172'],
    ['PostgreSQL Global Development Group', 'PostgreSQL', '15.6'],
    ['Microsoft Corporation', 'Microsoft .NET Runtime', '8.0.4'],
    ['Datadog, Inc.', 'Datadog Agent', '7.52.0'],
    ['Sophos Limited', 'Sophos Endpoint Agent', '2024.1.0'],
    ['Igor Pavlov', '7-Zip', '23.01'],
    ['Simon Tatham', 'PuTTY', '0.80'],
    ['Notepad++ Team', 'Notepad++', '8.6.4'],
  ] },
};

/** The inventory file of the three servers, one row per software. */
export function inventoryCsv() {
  const rows = Object.entries(SERVER_SOFTWARE).flatMap(([server, { fqdn, system, software }]) => software
    .map(([publisher, name, version]) => [server, fqdn, system, publisher, name, version]));
  return [['server', 'fqdn', 'operating_system', 'publisher', 'software', 'version'], ...rows]
    .map((cells) => cells.map((cell) => `"${cell}"`).join(';')).join('\n');
}

/**
 * What a person answers for the software Kadratis does not recognize by itself: a technology of the
 * register, a new technology or utility, or nothing to follow. The agents of Datadog and Sophos and
 * Certbot stay questions, for the review screen to have some.
 */
const SOFTWARE_ANSWERS = {
  'Veeam Backup & Replication': 'technology',
  PgBouncer: { as: 'technology' },
  PuTTY: { as: 'utility' },
  'Veeam Backup Enterprise Manager': 'set_aside',
};

/** Imports the software of the three servers, answers the questions above and writes it on the records. */
export async function ensureServerSoftware({ request, apiGet, apiPost, getAll, warn, ok }) {
  const upload = { uploadBytes: Buffer.from(inventoryCsv(), 'utf8'), uploadName: 'server-software.csv' };
  const result = await request('POST', '/inventory/file/import?dryRun=false', undefined, upload);
  if (!result?.ok) throw new Error(`Software inventory: ${JSON.stringify(result?.errors)}`);
  for (const row of await getAll('/inventory/software?limit=100&state=to_decide')) {
    const answer = SOFTWARE_ANSWERS[row.name];
    if (!answer || row.state !== 'to_decide') continue;
    const target = answer.as
      ? { kind: 'new', name: row.name, editor: row.publisher, as: answer.as }
      : row.candidates.find((candidate) => candidate.kind === answer);
    if (answer !== 'set_aside' && !target) {
      warn(`Software '${row.name}' not tied to its record`);
      continue;
    }
    const decision = answer === 'set_aside' ? { action: 'set_aside' } : { action: 'link', target };
    await apiPost('/inventory/software/decide', { ids: [row.id], decision });
  }
  const summary = await apiGet('/inventory/summary');
  if (summary.software.ready || summary.servers.ready) await apiPost('/inventory/apply', {});
  ok('Software inventory ensured');
}
