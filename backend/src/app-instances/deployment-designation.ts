import { deploymentLabel, type DeploymentCompany, type DeploymentLabel } from './deployment-label';

/**
 * How a reader names a deployment it lists: its id and the pieces of its label (`deploymentLabel`),
 * read for many deployments in one statement. Since an environment may hold several deployments
 * (one per set of companies served, or told apart by a name), a row about a deployment carries this
 * beside its environment; the screens and the assistant write the label from the pieces.
 */
export type DeploymentDesignation = DeploymentLabel & { id: string; application_id: string };

type Querier = { query: (sql: string, params?: unknown[]) => Promise<any> };

/**
 * The designation of each deployment of `ids` (a deployment of another tenant, or gone, is left
 * out), keyed by its id in lower case. `alone` compares it with every deployment of its application,
 * so a reader that lists a few of them still says whether the environment suffices.
 */
export async function readDeploymentDesignations(
  manager: Querier,
  tenantId: string,
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, DeploymentDesignation>> {
  const wanted = Array.from(new Set(Array.from(ids).filter((id): id is string => !!id).map((id) => id.toLowerCase())));
  const out = new Map<string, DeploymentDesignation>();
  if (wanted.length === 0) return out;
  const rows: Array<{ id: string; application_id: string; environment: string; name: string | null; companies: DeploymentCompany[] | null }> = await manager.query(
    `SELECT s.id::text AS id, s.application_id::text AS application_id, s.environment, s.name,
            (SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name) ORDER BY lower(c.name), c.id)
               FROM app_instance_companies l
               JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
              WHERE l.tenant_id = s.tenant_id AND l.app_instance_id = s.id) AS companies
       FROM app_instances s
      WHERE s.tenant_id = $1
        AND s.application_id IN (SELECT w.application_id FROM app_instances w WHERE w.tenant_id = $1 AND w.id = ANY($2::uuid[]))`,
    [tenantId, wanted],
  );
  const deployments = rows.map((row) => ({ ...row, id: row.id.toLowerCase(), companies: row.companies ?? [] }));
  for (const deployment of deployments) {
    if (!wanted.includes(deployment.id)) continue;
    const siblings = deployments.filter((other) => other.application_id === deployment.application_id);
    out.set(deployment.id, { id: deployment.id, application_id: deployment.application_id, ...deploymentLabel(deployment, siblings) });
  }
  return out;
}

/**
 * The label as text: the environment alone when it suffices, else the environment, the name and
 * the companies ("prod · Europe · Armor SA, Bretagne SAS"), or `allCompanies` for a shared one.
 * `environment` is the environment as the caller writes it (its code, or its name in a language).
 */
export function deploymentLabelText(label: DeploymentLabel, environment: string = label.environment, allCompanies = 'all companies'): string {
  if (label.alone) return environment;
  const companies = label.shared ? allCompanies : label.companies.map((company) => company.name).join(', ');
  return [environment, label.name, companies].filter(Boolean).join(' · ');
}

/** The pieces a row about a deployment adds (the environment stays where the row had it). */
export function deploymentPieces(designation: DeploymentDesignation | undefined | null) {
  if (!designation) return null;
  const { name, companies, shared, alone } = designation;
  return { name, companies, shared, alone };
}
