import { deploymentLabelText, type DeploymentDesignation } from '../app-instances/deployment-designation';
import type { DeploymentLabel } from '../app-instances/deployment-label';

/**
 * How the assistant and the MCP server name a deployment: its id, environment, name, the companies
 * it serves (the whole list), whether it is shared, and its label as text. Since an environment may
 * hold several deployments of an application (one per set of companies served, or told apart by a
 * name), the environment alone no longer designates one.
 *
 * The companies are read with the right on companies, as an application's companies
 * (`RIGHT_GATED_FIELDS`): without it they are null, `shared` too, and the read names the field in
 * `fields_withheld`; never an empty list, which would say "shared".
 */

/** A shared deployment, in plain words: it serves every company of its application, those added later too. */
export const AI_SHARED_DEPLOYMENT = 'all companies of the application';

export const AI_DEPLOYMENT_COMPANIES_WITHHELD = {
  field: 'deployments.companies',
  reason: 'The companies a deployment serves are read with the right on companies (Master data, reader level), and this person does not have it. '
    + 'Tell them the companies of the deployments are not available to them, and never report a deployment as shared or as serving no company.',
};

/** The label as the assistant writes it: "prod · Armor SA", "prod · Group · all companies of the application", or "prod" alone. */
export function aiDeploymentLabel(label: DeploymentLabel, readsCompanies: boolean): string {
  if (readsCompanies || label.alone) return deploymentLabelText(label, label.environment, AI_SHARED_DEPLOYMENT);
  return [label.environment, label.name].filter(Boolean).join(' · ');
}

/** A deployment as the assistant reads it, companies by name (a list). */
export function aiDeployment(designation: DeploymentDesignation, readsCompanies: boolean) {
  return {
    deployment_id: designation.id,
    environment: designation.environment,
    name: designation.name,
    companies: readsCompanies ? designation.companies.map((company) => company.name) : null,
    shared: readsCompanies ? designation.shared : null,
    label: aiDeploymentLabel(designation, readsCompanies),
  };
}

/** The same, flat (the entity context's metadata holds scalars): the companies joined, `AI_SHARED_DEPLOYMENT` for a shared one. */
export function aiDeploymentMetadata(designation: DeploymentDesignation, readsCompanies: boolean): Record<string, string | boolean | null> {
  const read = aiDeployment(designation, readsCompanies);
  return {
    ...read,
    companies: read.companies === null ? null : designation.shared ? AI_SHARED_DEPLOYMENT : read.companies.join(', '),
  };
}
