/**
 * How a deployment is named, and which deployment serves a company: pure functions over the
 * deployments of one application, as `AppInstancesService.list` returns them.
 *
 * A deployment names the companies it serves; none means shared: it serves every company of its
 * application, those added later included. Its label is its environment and its name when it has one;
 * when the environment holds other deployments, its companies sorted too ("Production · Europe ·
 * Fromage & Co SA", "Production · all companies"). A name entered is always part of the label. The
 * pieces are returned whole, the caller writes the text: the assistant receives every company, a
 * screen may shorten the list.
 */

export type DeploymentCompany = { id: string; name: string };

export type LabelledDeployment = {
  id: string;
  environment: string;
  name: string | null;
  companies: DeploymentCompany[];
};

export type DeploymentLabel = {
  environment: string;
  /** Null without a name. */
  name: string | null;
  /** Every company it serves, sorted by name; empty when it is shared. */
  companies: DeploymentCompany[];
  /** It serves every company of the application (no company named). */
  shared: boolean;
  /** The only deployment of its environment: its label leaves out its companies (never its name). */
  alone: boolean;
};

const byName = (a: DeploymentCompany, b: DeploymentCompany) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/** The pieces of `deployment`'s label, among `deployments`, the deployments of its application (itself included or not). */
export function deploymentLabel(deployment: LabelledDeployment, deployments: readonly LabelledDeployment[]): DeploymentLabel {
  const shared = deployment.companies.length === 0;
  const alone = !deployments.some((other) => other.id !== deployment.id && other.environment === deployment.environment);
  const name = deployment.name?.trim() ? deployment.name.trim() : null;
  return { environment: deployment.environment, name, companies: [...deployment.companies].sort(byName), shared, alone };
}

export type DeploymentOfCompany<T> =
  | { kind: 'one'; deployment: T }
  | { kind: 'tie'; candidates: T[] }
  | { kind: 'none' };

/**
 * "The deployment of company A" in `environment`: among the deployments of that environment that
 * serve A (a shared one serves every company of the application, `applicationCompanyIds`), the one
 * whose set of companies is the smallest (a shared one counts every company of the application).
 * Several of the same size: the candidates, for the caller to ask. None serves A: `none`.
 */
export function deploymentOfCompany<T extends Pick<LabelledDeployment, 'environment' | 'companies'>>(
  deployments: readonly T[],
  query: { environment: string; companyId: string; applicationCompanyIds: readonly string[] },
): DeploymentOfCompany<T> {
  const companyId = query.companyId.toLowerCase();
  const ofApplication = new Set(query.applicationCompanyIds.map((id) => id.toLowerCase()));
  const serving: Array<{ deployment: T; size: number }> = [];
  for (const deployment of deployments) {
    if (deployment.environment !== query.environment) continue;
    if (deployment.companies.length === 0) {
      if (ofApplication.has(companyId)) serving.push({ deployment, size: ofApplication.size });
    } else if (deployment.companies.some((company) => company.id.toLowerCase() === companyId)) {
      serving.push({ deployment, size: deployment.companies.length });
    }
  }
  if (serving.length === 0) return { kind: 'none' };
  const smallest = Math.min(...serving.map((entry) => entry.size));
  const best = serving.filter((entry) => entry.size === smallest).map((entry) => entry.deployment);
  return best.length === 1 ? { kind: 'one', deployment: best[0] } : { kind: 'tie', candidates: best };
}
